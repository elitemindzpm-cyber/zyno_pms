// server/services/procurement-flow.ts
// Purchase order, shipment and goods receipt. Each action runs in one transaction: a document is saved with its
// items, quantities, stock and ledger entry, or nothing is saved at all.
import { txn } from '../lib/prisma';
import { HttpError } from '../lib/errors';
import { money } from '../lib/money';
import { currentTenantId } from '../lib/tenant-context';
import { postManualVoucher } from '../lib/finance-rpc';
import { assertModulePeriodOpen } from '../lib/module-periods';
import { ensureFixedAssetLedgerTx, ensureStockInventoryAccountTx, ensureVendorLedgerTx } from '../lib/vendor-ledger';
import { assetRows, assetTerms, costByCategory, isAssetLine, type AssetTerms } from '../lib/grn-assets';
import {
  storeList, storeNumber, receiptRemarks, qty, outstandingQty, shippableQty, receiptError, lineItemType, requestLines, storeRemark, shipmentLines, legacyOrderLines, findOrderLine, type ShipmentLine,
} from '../lib/procurement-qty';

const text = (v: unknown): string | null => { const s = String(v ?? '').trim(); return s || null; };
const isoDay = (v: unknown): string => {
  const s = String(v || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : new Date().toISOString().slice(0, 10);
};
export const NON_STOCK_EXPENSE = '51004006';   // Cost of CMEP Materials, the same default as material issues
/** Id the screen gives a document before saving it, so sending the same save twice cannot make two. */
const requestId = (v: unknown): string | undefined => {
  const s = String(v ?? '').toLowerCase();
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s) ? s : undefined;
};
const asDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** Next document number, taken inside the transaction so a failed save does not use one up. */
export async function nextNumberTx(tx: any, type: 'PO' | 'SH' | 'GRR'): Promise<string> {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  await tx.$executeRaw`INSERT INTO proc_document_sequences (document_type, prefix, current_number, padding_length, fiscal_year)
    VALUES (${type}, ${type}, 1, 6, ${year}) ON DUPLICATE KEY UPDATE current_number = current_number + 1`;
  const rows = await tx.$queryRaw`SELECT prefix, current_number, padding_length FROM proc_document_sequences
    WHERE document_type = ${type} AND fiscal_year = ${year}`;
  return `${rows[0].prefix || type}-${year}-${String(Number(rows[0].current_number)).padStart(Number(rows[0].padding_length) || 6, '0')}`;
}

/** Next receipt number of a store: GRN-<year>/<store>/<number>, each store counting from 1. */
async function nextGrnNumberTx(tx: any, warehouse: string): Promise<string> {
  const org = currentTenantId() ?? process.env.DEFAULT_TENANT_ID ?? 'a0000000-0000-0000-0000-000000000001';
  const rows = await tx.$queryRaw`SELECT v FROM app_kv_store WHERE tenant_id = ${org} AND k = 'proc_stores' FOR UPDATE`;
  const stores = storeList(rows[0]?.v);
  if (!storeNumber(stores, warehouse)) {
    // Received into a store that is not on the list yet: add it, so it has a number from now on.
    stores.push(warehouse);
    await tx.$executeRaw`INSERT INTO app_kv_store (tenant_id, k, v) VALUES (${org}, 'proc_stores', ${JSON.stringify(stores)}) ON DUPLICATE KEY UPDATE v = VALUES(v)`;
  }
  const store = storeNumber(stores, warehouse);
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const series = `GRN/${store}`;
  await tx.$executeRaw`INSERT INTO proc_document_sequences (document_type, prefix, current_number, padding_length, fiscal_year)
    VALUES (${series}, 'GRN', 1, 5, ${year}) ON DUPLICATE KEY UPDATE current_number = current_number + 1`;
  const seq = await tx.$queryRaw`SELECT current_number FROM proc_document_sequences WHERE document_type = ${series} AND fiscal_year = ${year}`;
  return `GRN-${year}/${store}/${String(Number(seq[0].current_number)).padStart(5, '0')}`;
}

/** Locks the order so two people cannot ship or receive the same quantity at once. */
async function lockOrder(tx: any, poId: unknown) {
  const id = String(poId || '');
  await tx.$queryRaw`SELECT id FROM proc_purchase_orders WHERE id = ${id} FOR UPDATE`;
  const po = await tx.proc_purchase_orders.findUnique({ where: { id } });
  if (!po) throw new HttpError(404, 'Purchase order not found');
  if (String(po.status) !== 'APPROVED') {
    throw new HttpError(409, `Purchase order ${po.doc_number} is ${po.status}. Only an approved, open order can be shipped or received.`);
  }
  const stored = () => tx.proc_purchase_order_lines.findMany({ where: { purchase_order_id: id }, orderBy: { line_no: 'asc' } });
  let lines = await stored();
  if (!lines.length) {
    // An older order without stored lines gets them now, so quantities can be tracked from here on.
    const prNumber = /PR-\d+-\d+/.exec(String(po.remarks || ''))?.[0];
    const pr = po.purchase_request_id ? await tx.proc_purchase_requests.findUnique({ where: { id: po.purchase_request_id } })
      : prNumber ? await tx.proc_purchase_requests.findFirst({ where: { doc_number: prNumber } }) : null;
    await tx.proc_purchase_order_lines.createMany({
      data: legacyOrderLines(po, pr?.remarks).map((l: any, i: number) => {
        const name = text(l.itemName) || text(l.description) || 'Item';
        const rate = Number(l.unitRate) || 0;
        return {
          purchase_order_id: id, line_no: i + 1, item_type: lineItemType(l.itemType, l.budgetType), item_code: text(l.itemCode), item_name: name,
          description: text(l.description) || name, quantity: qty(l.quantity), ordered_quantity: qty(l.quantity), received_quantity: 0, accepted_quantity: 0,
          rejected_quantity: 0, uom: text(l.uom) || 'Nos', unit_rate: rate, line_total: money(qty(l.quantity) * rate),
          property_id: text(l.propertyId), unit_id: text(l.unitId), remarks: storeRemark(l.storeName),
        };
      }),
    });
    lines = await stored();
  }
  return { po, lines };
}

/** Quantity already delivered (accepted + rejected) against each order line, per shipment. */
async function deliveredByShipment(tx: any, poId: string): Promise<Map<string, Map<string, number>>> {
  const receipts = await tx.proc_goods_receipts.findMany({
    where: { purchase_order_id: poId, shipment_id: { not: null }, status: { notIn: ['CANCELLED', 'REJECTED'] } },
    include: { proc_grn_lines: true },
  });
  const out = new Map<string, Map<string, number>>();
  for (const r of receipts) {
    const m = out.get(r.shipment_id) ?? new Map<string, number>();
    for (const l of r.proc_grn_lines) m.set(l.purchase_order_line_id, qty((m.get(l.purchase_order_line_id) ?? 0) + Number(l.received_quantity ?? 0)));
    out.set(r.shipment_id, m);
  }
  return out;
}

// ── Purchase order ──────────────────────────────────────────────────────────────
export async function createPurchaseOrder(b: any) {
  const input: any[] = Array.isArray(b?.lines) ? b.lines : [];
  if (!input.length) throw new HttpError(400, 'Add at least one item');
  const lines = input.map((l, i) => {
    const name = text(l.item_name) || text(l.description);
    const quantity = qty(l.quantity);
    const rate = Number(l.unit_rate ?? 0);
    if (!name) throw new HttpError(400, `Line ${i + 1}: choose an item`);
    if (!(quantity > 0)) throw new HttpError(400, `${name}: quantity must be above zero`);
    if (!Number.isFinite(rate) || rate < 0) throw new HttpError(400, `${name}: rate cannot be negative`);
    return { ...l, name, quantity, rate, total: money(quantity * rate), prLineNo: l.pr_line_no ? Number(l.pr_line_no) : null };
  });

  return txn(async (tx) => {
    // Lock the request before any other read, so the quantity already ordered is current when two people order at once.
    const prId = text(b.purchase_request_id);
    if (prId) await tx.$queryRaw`SELECT id FROM proc_purchase_requests WHERE id = ${prId} FOR UPDATE`;

    const day = isoDay(b.po_date);
    await assertModulePeriodOpen('PROCUREMENT', day, tx);
    const vendorId = Number(b.vendor_id);
    const vendor = Number.isInteger(vendorId) && vendorId > 0 ? await tx.fin_vendors.findUnique({ where: { id: vendorId } }) : null;
    if (!vendor) throw new HttpError(400, 'Choose a supplier');

    const prLineIds = new Map<number, string>();
    let closeRequest = false;
    if (prId) {
      const pr = await tx.proc_purchase_requests.findUnique({ where: { id: prId } });
      if (!pr) throw new HttpError(404, 'Purchase request not found');
      if (String(pr.status) !== 'APPROVED') throw new HttpError(409, `Purchase request ${pr.doc_number} is ${pr.status}, so no order can be issued against it`);

      // Requests keep their items in remarks. They are copied to the request-line table on the first order so that
      // each order line can point to the request line it fulfils.
      let prLines = await tx.proc_purchase_request_lines.findMany({ where: { purchase_request_id: prId }, orderBy: { line_no: 'asc' } });
      if (!prLines.length) {
        const saved = requestLines(pr.remarks);
        if (saved.length) {
          await tx.proc_purchase_request_lines.createMany({
            data: saved.map((l: any, i: number) => ({
              purchase_request_id: prId, line_no: i + 1, item_type: lineItemType(l.itemType, l.budgetType),
              item_code: text(l.itemCode), item_name: text(l.itemName) || text(l.description) || 'Item', description: text(l.description),
              quantity: qty(l.quantity), uom: text(l.uom) || 'Nos', estimated_unit_rate: Number(l.unitRate) || 0,
              line_total: money(qty(l.quantity) * (Number(l.unitRate) || 0)),
              property_id: text(l.propertyId), unit_id: text(l.unitId), remarks: storeRemark(l.storeName),
            })),
          });
          prLines = await tx.proc_purchase_request_lines.findMany({ where: { purchase_request_id: prId }, orderBy: { line_no: 'asc' } });
        }
      }
      if (prLines.length) {
        const prior = await tx.proc_purchase_order_lines.findMany({
          where: { source_pr_line_id: { in: prLines.map((l: any) => l.id) }, proc_purchase_orders: { status: { notIn: ['CANCELLED', 'REJECTED'] } } },
        });
        const ordered = new Map<string, number>();
        for (const l of prior) ordered.set(l.source_pr_line_id, qty((ordered.get(l.source_pr_line_id) ?? 0) + Number(l.quantity ?? 0)));
        for (const l of lines) {
          if (!l.prLineNo) continue;
          const src = prLines.find((p: any) => p.line_no === l.prLineNo);
          if (!src) throw new HttpError(400, `${l.name}: not found on purchase request ${pr.doc_number}`);
          if ((src.item_code || '') !== (text(l.item_code) || '')) throw new HttpError(400, `${l.name}: the request asked for ${src.item_name}`);
          const left = Math.max(0, qty(Number(src.quantity) - (ordered.get(src.id) ?? 0)));
          if (l.quantity > left) throw new HttpError(409, `${l.name}: ${l.quantity} is more than the ${left} left to order on ${pr.doc_number}`);
          ordered.set(src.id, qty((ordered.get(src.id) ?? 0) + l.quantity));
          prLineIds.set(l.prLineNo, src.id);
        }
        closeRequest = prLines.every((p: any) => (ordered.get(p.id) ?? 0) >= qty(p.quantity));
      } else {
        closeRequest = true;   // an old request with no item detail is fulfilled by its first order
      }
    }

    const docNumber = await nextNumberTx(tx, 'PO');
    const total = money(lines.reduce((s, l) => s + l.total, 0));
    const po = await tx.proc_purchase_orders.create({
      data: {
        doc_number: docNumber, po_date: asDate(day), vendor_id: vendorId, purchase_request_id: prId,
        status: 'DRAFT', posting_status: 'UNPOSTED', property_id: text(lines[0].property_id), unit_id: text(lines[0].unit_id),
        subtotal: total, tax_amount: 0, discount_amount: 0, total_amount: total,
        payment_terms: text(b.payment_terms), delivery_terms: text(b.delivery_terms), remarks: text(b.remarks),
      },
    });
    await tx.proc_purchase_order_lines.createMany({
      data: lines.map((l, i) => ({
        purchase_order_id: po.id, line_no: i + 1, source_pr_line_id: l.prLineNo ? prLineIds.get(l.prLineNo) ?? null : null,
        item_type: lineItemType(l.item_type, l.budget_type), item_code: text(l.item_code), item_name: l.name, description: text(l.description) || l.name,
        quantity: l.quantity, ordered_quantity: l.quantity, received_quantity: 0, accepted_quantity: 0, rejected_quantity: 0,
        uom: text(l.uom) || 'Nos', unit_rate: l.rate, line_total: l.total,
        property_id: text(l.property_id), unit_id: text(l.unit_id), remarks: storeRemark(l.store_name),
      })),
    });
    if (prId && closeRequest) await tx.proc_purchase_requests.update({ where: { id: prId }, data: { status: 'CLOSED' } });
    return { id: po.id, doc_number: docNumber, lines: lines.length, request_closed: Boolean(prId && closeRequest) };
  });
}

// ── Shipment ────────────────────────────────────────────────────────────────────
export async function createShipment(b: any) {
  return txn(async (tx) => {
    const { po, lines } = await lockOrder(tx, b?.purchase_order_id);
    const day = isoDay(b.shipment_date);
    await assertModulePeriodOpen('PROCUREMENT', day, tx);
    const delivered = await deliveredByShipment(tx, po.id);
    const inTransit = new Map<string, number>();
    const open = await tx.proc_shipments.findMany({ where: { purchase_order_id: po.id, status: { notIn: ['CANCELLED', 'REJECTED', 'CLOSED'] } } });
    for (const s of open) {
      for (const l of shipmentLines(s.remarks)) {
        const left = Math.max(0, qty(Number(l.quantity) - (delivered.get(s.id)?.get(l.po_line_id) ?? 0)));
        inTransit.set(l.po_line_id, qty((inTransit.get(l.po_line_id) ?? 0) + left));
      }
    }

    const shipped: ShipmentLine[] = [];
    let value = 0;
    for (const raw of Array.isArray(b.lines) ? b.lines : []) {
      const quantity = qty(raw?.quantity);
      if (quantity === 0) continue;
      const line = findOrderLine<any>(lines, raw.po_line_id);
      if (!line) throw new HttpError(400, 'A shipment item is not on this purchase order');
      if (shipped.some((s) => s.po_line_id === line.id)) throw new HttpError(400, `${line.item_name} is listed twice`);
      if (quantity < 0) throw new HttpError(400, `${line.item_name}: quantity cannot be negative`);
      const left = shippableQty(line.quantity, line.accepted_quantity, inTransit.get(line.id));
      if (quantity > left) throw new HttpError(409, `${line.item_name}: ${quantity} is more than the ${left} left to ship`);
      shipped.push({ po_line_id: line.id, line_no: line.line_no, item_code: line.item_code, item_name: line.item_name, uom: line.uom || 'Nos', quantity });
      value += quantity * Number(line.unit_rate ?? 0);
    }
    if (!shipped.length) throw new HttpError(400, 'Enter a quantity for at least one item');

    const shipmentNumber = await nextNumberTx(tx, 'SH');
    const eta = text(b.estimated_arrival);
    const details = {
      carrier_name: text(b.carrier_name) || '', tracking_number: text(b.tracking_number) || '', origin_country: text(b.origin_country) || '',
      destination_port: text(b.destination_port) || '', incoterm: text(b.incoterm) || '', estimated_arrival: eta || '',
      customs_declaration_no: text(b.customs_declaration_no) || '', in_transit_value: money(value), lines: shipped,
    };
    const row = await tx.proc_shipments.create({
      data: {
        shipment_number: shipmentNumber, purchase_order_id: po.id, vendor_id: po.vendor_id, shipment_date: asDate(day),
        expected_arrival_date: eta ? asDate(isoDay(eta)) : null, shipping_mode: text(b.carrier_name), tracking_number: text(b.tracking_number),
        origin_country: text(b.origin_country), destination_city: text(b.destination_port), status: 'APPROVED', remarks: JSON.stringify(details),
      },
    });
    return { id: row.id, shipment_number: shipmentNumber };
  });
}

// ── Goods receipt ───────────────────────────────────────────────────────────────
/** Saves the receipt and its items, updates the order and stock, and posts Dr Stock (fixed asset account for assets, expense for services) / Cr Supplier for accepted goods. */
export const receiveGoods = (b: any, userId: string | null) => txn((tx) => receiveGoodsTx(tx, b, userId));

export async function receiveGoodsTx(tx: any, b: any, userId: string | null, post: (voucher: any, tx: any) => Promise<any[]> = postManualVoucher) {
  const id = requestId(b?.request_id);
  // The order is locked first, so a repeat of this save waits for the original and then finds its receipt.
  await tx.$queryRaw`SELECT id FROM proc_purchase_orders WHERE id = ${String(b?.purchase_order_id || '')} FOR UPDATE`;
  const saved = id ? await tx.proc_goods_receipts.findUnique({ where: { id } }) : null;
  if (saved) {
    if (saved.purchase_order_id !== String(b.purchase_order_id)) throw new HttpError(409, 'This receipt was already saved for another order');
    const order = await tx.proc_purchase_orders.findUnique({ where: { id: saved.purchase_order_id } });
    return {
      id: saved.id, grn_number: saved.grn_number, total_amount: Number(saved.total_amount ?? 0), order_closed: String(order?.status) === 'CLOSED',
      voucher_number: null, vendor_ledger_code: null, assets_created: 0, already_saved: true,
    };
  }
  const { po, lines } = await lockOrder(tx, b?.purchase_order_id);
  const day = isoDay(b.grn_date);
  await assertModulePeriodOpen('PROCUREMENT', day, tx);
  const warehouse = text(b.warehouse_name);
  if (!warehouse) throw new HttpError(400, 'Choose the receiving warehouse or store');

  let shipment: any = null;
  let expected: ShipmentLine[] = [];
  let earlier = new Map<string, number>();
  if (text(b.shipment_id)) {
    shipment = await tx.proc_shipments.findUnique({ where: { id: String(b.shipment_id) } });
    if (!shipment || shipment.purchase_order_id !== po.id) throw new HttpError(400, 'That shipment is not for this purchase order');
    if (String(shipment.status) !== 'APPROVED') throw new HttpError(409, `Shipment ${shipment.shipment_number} is ${shipment.status}`);
    expected = shipmentLines(shipment.remarks);
    earlier = (await deliveredByShipment(tx, po.id)).get(shipment.id) ?? earlier;
  }

  const received: Array<{ line: any; accepted: number; rejected: number; rate: number; amount: number; reason: string | null }> = [];
  for (const raw of Array.isArray(b.lines) ? b.lines : []) {
    const accepted = qty(raw?.accepted);
    const rejected = qty(raw?.rejected);
    if (accepted === 0 && rejected === 0) continue;
    const line = findOrderLine<any>(lines, raw.po_line_id);
    if (!line) throw new HttpError(400, 'A received item is not on this purchase order');
    if (received.some((r) => r.line.id === line.id)) throw new HttpError(400, `${line.item_name} is listed twice`);
    let problem = receiptError(line.item_name, outstandingQty(line.quantity, line.accepted_quantity), accepted, rejected);
    if (!problem && expected.length) {
      const onBoard = Math.max(0, qty(Number(expected.find((e) => e.po_line_id === line.id)?.quantity ?? 0) - (earlier.get(line.id) ?? 0)));
      if (qty(accepted + rejected) > onBoard) problem = `${line.item_name}: shipment ${shipment.shipment_number} has only ${onBoard} left to receive`;
    }
    if (problem) throw new HttpError(409, problem);
    const rate = Number(line.unit_rate ?? 0);
    received.push({ line, accepted, rejected, rate, amount: money(accepted * rate), reason: text(raw.rejection_reason) });
  }
  if (!received.some((r) => r.accepted > 0)) throw new HttpError(400, 'Enter an accepted quantity for at least one item');

  // Services and labour are not kept in stock (item master): they are an expense, and add nothing to the store.
  const codes = received.map((r) => r.line.item_code).filter(Boolean);
  const master = new Map<string, any>((codes.length ? await tx.procurement_items.findMany({ where: { item_code: { in: codes } }, select: { item_code: true, category: true, is_stockable: true } }) : [])
    .map((i: any) => [i.item_code, i]));
  const stockable = (line: any) => master.get(line.item_code)?.is_stockable !== false;
  // Fixed assets go to the asset register with the depreciation entered on the receipt, not to the store.
  const assets = new Map<string, AssetTerms>();
  for (const r of received) {
    if (r.accepted > 0 && isAssetLine(r.line, stockable(r.line))) {
      const raw = b.lines.find((l: any) => findOrderLine<any>(lines, l.po_line_id)?.id === r.line.id)?.asset;
      assets.set(r.line.id, assetTerms(r.line.item_name, raw, master.get(r.line.item_code)?.category, r.rate));
    }
  }

  const grnNumber = await nextGrnNumberTx(tx, warehouse);
  const total = money(received.reduce((s, r) => s + r.amount, 0));
  const grn = await tx.proc_goods_receipts.create({
    data: {
      ...(id ? { id } : {}),
      grn_number: grnNumber, purchase_order_id: po.id, shipment_id: shipment?.id ?? null, vendor_id: po.vendor_id, grn_date: asDate(day),
      warehouse_name: warehouse, receiving_location: text(b.receiving_location), status: 'APPROVED', posting_status: total > 0 ? 'POSTED' : 'UNPOSTED',
      subtotal: total, total_amount: total, remarks: receiptRemarks(b.delivery_note_number, b.supplier_invoice_number, b.remarks),
    },
  });
  await tx.proc_grn_lines.createMany({
    data: received.map((r, i) => ({
      goods_receipt_id: grn.id, purchase_order_line_id: r.line.id, line_no: i + 1, item_code: r.line.item_code, item_name: r.line.item_name,
      description: r.line.description, ordered_quantity: r.line.quantity, received_quantity: qty(r.accepted + r.rejected),
      accepted_quantity: r.accepted, rejected_quantity: r.rejected, rejection_reason: r.reason, uom: r.line.uom, unit_rate: r.rate,
      accepted_amount: r.amount, property_id: r.line.property_id, unit_id: r.line.unit_id, remarks: r.line.remarks,
    })),
  });

  const acceptedNow = new Map(received.map((r) => [r.line.id, r.accepted]));
  for (const r of received) {
    await tx.proc_purchase_order_lines.update({
      where: { id: r.line.id },
      data: {
        received_quantity: qty(Number(r.line.received_quantity ?? 0) + r.accepted + r.rejected),
        accepted_quantity: qty(Number(r.line.accepted_quantity ?? 0) + r.accepted),
        rejected_quantity: qty(Number(r.line.rejected_quantity ?? 0) + r.rejected),
      },
    });
    // Fixed assets are registered below, services have no stock; everything else is drawn from the store later.
    const units = Math.floor(r.accepted);
    const code = String(r.line.item_code || '');
    if (code && units > 0 && stockable(r.line) && !assets.has(r.line.id)) {
      const rows = await tx.$queryRaw`SELECT id, quantity_on_hand, unit_cost FROM inventory_parts WHERE sku = ${r.line.item_code} FOR UPDATE`;
      if (!rows.length) {
        await tx.inventory_parts.create({ data: { name: r.line.item_name, sku: r.line.item_code, quantity_on_hand: units, unit_cost: money(r.rate) } });
      } else {
        const had = Math.max(0, Number(rows[0].quantity_on_hand) || 0);
        const cost = money((had * (Number(rows[0].unit_cost) || 0) + units * r.rate) / (had + units));
        await tx.$executeRaw`UPDATE inventory_parts SET quantity_on_hand = quantity_on_hand + ${units}, unit_cost = ${cost} WHERE id = ${rows[0].id}`;
      }
    }
  }

  const complete = lines.every((l: any) => outstandingQty(l.quantity, Number(l.accepted_quantity ?? 0) + (acceptedNow.get(l.id) ?? 0)) === 0);
  if (complete) await tx.proc_purchase_orders.update({ where: { id: po.id }, data: { status: 'CLOSED', posting_status: 'POSTED' } });
  if (shipment && expected.length) {
    const now = new Map(received.map((r) => [r.line.id, qty(r.accepted + r.rejected)]));
    const landed = expected.every((e) => qty((earlier.get(e.po_line_id) ?? 0) + (now.get(e.po_line_id) ?? 0)) >= qty(e.quantity));
    if (landed) await tx.proc_shipments.update({ where: { id: shipment.id }, data: { status: 'CLOSED', actual_arrival_date: asDate(day) } });
  }

  // One register row per unit, ready to be allocated.
  let assetsCreated = 0;
  if (assets.size) {
    const vendor = await tx.fin_vendors.findUnique({ where: { id: po.vendor_id }, select: { name: true } });
    const rows = received.filter((r) => assets.has(r.line.id)).flatMap((r) => assetRows(r.line, r.accepted, r.amount, assets.get(r.line.id)!,
      { grnNumber, poNumber: po.doc_number, supplier: vendor?.name ?? '', date: asDate(day) }));
    await tx.assets.createMany({ data: rows });
    assetsCreated = rows.length;
  }

  let voucher: string | null = null;
  let ledger: string | null = null;
  if (total > 0) {
    const capital: Array<{ code: string; name: string; amount: number }> = [];
    for (const c of costByCategory(received.filter((r) => assets.has(r.line.id)).map((r) => ({ category: assets.get(r.line.id)!.category, amount: r.amount })))) {
      capital.push({ ...(await ensureFixedAssetLedgerTx(tx, c.category)), amount: c.amount });
    }
    const expense = money(received.filter((r) => !assets.has(r.line.id) && !stockable(r.line)).reduce((s, r) => s + r.amount, 0));
    const stock = money(total - expense - capital.reduce((s, c) => s + c.amount, 0));
    const stockCode = await ensureStockInventoryAccountTx(tx);
    const supplier = await ensureVendorLedgerTx(tx, { vendorId: po.vendor_id });
    const posted = await post({
      voucher_date: day, voucher_type: 'Journal', reference_no: grnNumber, idempotency_key: `PROC:GRN:${grn.id}`,
      source_type: 'PROC_GRN', source_id: grn.id, property_id: null,
      description: `GRN ${grnNumber} — ${supplier.name} (PO: ${po.doc_number})`,
      lines: [
        ...(stock > 0 ? [{ account_code: stockCode, debit: stock, credit: 0, description: `Inventory / Stock in Hand — ${grnNumber} (PO: ${po.doc_number})` }] : []),
        ...capital.map((c) => ({ account_code: c.code, debit: c.amount, credit: 0, description: `Fixed asset: ${c.name} — ${grnNumber} (PO: ${po.doc_number})` })),
        ...(expense > 0 ? [{ account_code: NON_STOCK_EXPENSE, debit: expense, credit: 0, description: `Services / non-stock items — ${grnNumber} (PO: ${po.doc_number})` }] : []),
        { account_code: supplier.code, debit: 0, credit: total, description: `Supplier Payable — ${supplier.name} (${grnNumber})` },
      ],
      created_by: userId,
    } as any, tx);
    voucher = (posted?.[0] as any)?.voucher_number ?? grnNumber;
    ledger = supplier.code;
  }
  return { id: grn.id, grn_number: grnNumber, total_amount: total, order_closed: complete, voucher_number: voucher, vendor_ledger_code: ledger, assets_created: assetsCreated, already_saved: false };
}
