import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { organizationUnitsPath, type Unit } from "../../lib/organization";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

type ProgramUnitOption = Pick<Unit, "id" | "name" | "code" | "status" | "organizations">;

export function ProgramUnitField({
  id, units, value, status, error, canManage, onChange, onReload, onOpenSettings,
}: {
  id: string;
  units: ProgramUnitOption[];
  value: string;
  status: "loading" | "ready" | "error";
  error?: string;
  canManage: boolean;
  onChange: (id: string) => void;
  onReload: () => void;
  onOpenSettings: () => void;
}) {
  const [search, setSearch] = useState("");
  const canSearch = units.length > 6;
  const query = canSearch ? search.trim().toLocaleLowerCase("id-ID") : "";
  const visibleUnits = units.filter((unit) =>
    [unit.name, unit.code, unit.organizations?.name].join(" ").toLocaleLowerCase("id-ID").includes(query),
  );
  const selectedUnit = units.find((unit) => unit.id === value);
  const labelId = `${id}-label`;
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;

  return (
    <div className="program-form-wide program-setup-field">
      <div className="program-unit-heading">
        <p id={labelId} className="program-setup-label">Unit pengelola <span aria-hidden="true">*</span></p>
        {canManage && (
          <Button asChild variant="ghost" className="min-h-11 px-2 text-primary">
            <Link to={organizationUnitsPath} target="_blank" rel="noopener" onClick={onOpenSettings} aria-label="Kelola unit di tab baru">
              Kelola unit <ExternalLink size={14} aria-hidden="true" />
            </Link>
          </Button>
        )}
      </div>
      <p id={helpId} className="program-setup-hint">
        Unit menentukan siapa yang bisa mengelola program ini.
      </p>
      {status === "ready" && canSearch && (
        <Input
          aria-label="Cari unit"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
          placeholder="Cari nama, kode, atau organisasi"
        />
      )}
      <div
        id={id}
        role="radiogroup"
        tabIndex={-1}
        aria-labelledby={labelId}
        aria-describedby={error ? `${helpId} ${errorId}` : helpId}
        aria-invalid={Boolean(error)}
        aria-required="true"
        aria-busy={status === "loading"}
        className="program-unit-options"
      >
        {status === "ready" && visibleUnits.map((unit) => (
          <label key={unit.id} className="program-unit-option">
            <input type="radio" name={id} value={unit.id} checked={value === unit.id} onChange={() => onChange(unit.id)} />
            <span>
              <strong>{unit.name}</strong>
              <small>{[unit.code, unit.organizations?.name, unit.status === "archived" ? "Diarsipkan" : ""].filter(Boolean).join(" · ")}</small>
            </span>
          </label>
        ))}
      </div>
      {status === "loading" && <p className="program-setup-hint" role="status">Memuat pilihan unit…</p>}
      {status === "error" && (
        <div className="program-setup-retry" role="alert">
          <span>Pilihan unit belum dapat dimuat.</span>
          <Button variant="outline" type="button" onClick={onReload}>Coba lagi</Button>
        </div>
      )}
      {status === "ready" && units.length === 0 && (
        <div className="program-setup-retry">
          <p>
            {canManage
              ? "Belum ada unit aktif. Tambahkan unit melalui Kelola unit."
              : "Belum ada unit aktif untuk akun Anda. Hubungi Super Admin untuk mendapatkan akses unit."}
          </p>
          <Button variant="outline" type="button" onClick={onReload}><RefreshCw size={15} aria-hidden="true" /> Muat ulang pilihan</Button>
        </div>
      )}
      {status === "ready" && query && visibleUnits.length === 0 && (
        <p className="program-setup-hint" role="status">Tidak ada unit yang cocok dengan pencarian.</p>
      )}
      {status === "ready" && query && selectedUnit && !visibleUnits.includes(selectedUnit) && (
        <p className="program-setup-hint">Unit terpilih <strong>{selectedUnit.name}</strong></p>
      )}
      {error && <p id={errorId} className="program-setup-field-error" role="alert">{error}</p>}
    </div>
  );
}
