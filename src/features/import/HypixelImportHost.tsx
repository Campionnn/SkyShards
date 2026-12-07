import { lazy, Suspense } from "react";
import { useHypixelImportRequest } from "./importHost";

// The dialog, its session (fetch, mapping, preview) and the shard data load when first asked for: the layout is on every
// page, the dialog only when someone presses Import.
const ImportDialog = lazy(() => import("./ImportDialog").then((m) => ({ default: m.ImportDialog })));

/**
 * The one "Import from Hypixel" dialog (IMP-09), mounted once in the layout: the calculator's card, the header chip and
 * Manage Inventory all ask through `openHypixelImport` (importHost.ts), and it shows while a request is open.
 */
export const ImportHost = () => {
  const request = useHypixelImportRequest();
  if (!request) return null;
  return (
    <Suspense fallback={null}>
      <ImportDialog request={request} />
    </Suspense>
  );
};
