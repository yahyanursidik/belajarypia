import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

export function PretestReceiptLink({ path }: { path: string }) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  const url = new URL(path, window.location.origin).href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("manual");
    }
  }
  return (
    <div className="pretest-receipt">
      <Button variant="outline" size="sm" onClick={() => void copy()}><Copy size={15} />Salin tautan pribadi</Button>
      {state === "copied" && <small role="status">Tautan disalin.</small>}
      {state === "manual" && <label className="pretest-field">Salin tautan ini
        <Input readOnly value={url} onFocus={(event) => event.target.select()} />
      </label>}
    </div>
  );
}
