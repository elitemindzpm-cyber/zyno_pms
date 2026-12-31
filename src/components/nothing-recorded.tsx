import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";

/** A screen whose records ZYNO does not hold yet: it says so, and shows no figures. */
export function NothingRecorded({ title, description, message, children }: {
  title: string;
  description: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground mt-1">{description}</p>
      </div>
      <Card>
        <CardContent className="py-12 text-center">
          <p className="text-sm text-muted-foreground">{message}</p>
          {children && <div className="mt-4">{children}</div>}
        </CardContent>
      </Card>
    </div>
  );
}
