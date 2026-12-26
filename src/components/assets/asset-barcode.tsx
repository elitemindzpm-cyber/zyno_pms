import Barcode from "react-barcode";

// CODE128 encodes plain ASCII only.
const encodable = (code: string) => /^[\x20-\x7E]+$/.test(code);

/** Barcode of the asset code. Always black on white so scanners can read it in dark mode too. */
export function AssetBarcode({ code, height = 40, width = 1.4, showText = true }: {
  code?: string | null; height?: number; width?: number; showText?: boolean;
}) {
  const value = String(code ?? "").trim();
  if (!value) return <span className="text-[10px] italic text-muted-foreground">No asset code</span>;
  if (!encodable(value)) return <span className="text-[10px] italic text-muted-foreground">Code has characters a barcode cannot hold</span>;
  return (
    <span className="inline-block max-w-full overflow-hidden rounded bg-white p-1 [&_svg]:block [&_svg]:h-auto [&_svg]:max-w-full" role="img" aria-label={`Barcode ${value}`}>
      <Barcode value={value} format="CODE128" height={height} width={width} margin={4} fontSize={12} displayValue={showText} background="#ffffff" lineColor="#000000" />
    </span>
  );
}
