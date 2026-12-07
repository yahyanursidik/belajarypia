import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Building2, Pencil, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import type { Organization, OrganizationStatus, Unit } from "../../lib/organization";
import { supabase } from "../../lib/supabase";

const organizationFields = "id,name,legal_name,status";
const unitFields = "id,organization_id,code,name,description,status,organizations(name)";

function UnitEditor({
  unit,
  organizations,
  onClose,
  onSaved,
}: {
  unit?: Unit;
  organizations: Organization[];
  onClose: () => void;
  onSaved: (saved: Unit) => void;
}) {
  const activeOrganizations = organizations.filter((organization) => organization.status === "active");
  const [form, setForm] = useState(() => ({
    organization_id: unit?.organization_id ?? (activeOrganizations.length === 1 ? activeOrganizations[0].id : ""),
    code: unit?.code ?? "",
    name: unit?.name ?? "",
    description: unit?.description ?? "",
    status: unit?.status ?? ("active" as OrganizationStatus),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = {
      name: form.name.trim(),
      code: form.code.trim(),
      description: form.description.trim() || null,
      status: form.status,
    };
    if (!fields.name || !fields.code) {
      setError("Isi nama dan kode unit.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const request = unit
        ? supabase.from("units").update(fields).eq("id", unit.id)
        : supabase.from("units").insert({ ...fields, organization_id: form.organization_id });
      const { data, error } = await request.select(unitFields).single();
      if (error?.code === "23505") {
        setError("Kode unit ini sudah digunakan dalam organisasi yang dipilih.");
        return;
      }
      if (error || !data) throw new Error("Unit belum tersimpan.");
      onSaved(data as unknown as Unit);
    } catch {
      setError("Unit belum tersimpan. Coba simpan lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={unit ? "Ubah unit" : "Tambah unit"} busy={busy} onClose={onClose}>
      {error && <p className="program-error" role="alert">{error}</p>}
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        <fieldset className="program-form-grid" disabled={busy}>
          {unit ? (
            <div className="program-form-wide text-sm">
              <p className="font-medium">Organisasi</p>
              <p className="mt-1 text-muted-foreground">{unit.organizations?.name ?? organizations.find(({ id }) => id === unit.organization_id)?.name ?? "Organisasi unit"}</p>
            </div>
          ) : (
            <label className="program-form-wide">
              Organisasi
              <select className="field-control min-h-11" required value={form.organization_id}
                onChange={(event) => setForm({ ...form, organization_id: event.target.value })}>
                <option value="">Pilih organisasi</option>
                {activeOrganizations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
          )}
          <label>
            Nama unit
            <Input className="min-h-11" required value={form.name} placeholder="Akademi Bahasa"
              onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label>
            Kode unit
            <Input className="min-h-11" required value={form.code} placeholder="YPIA-BAHASA"
              onChange={(event) => setForm({ ...form, code: event.target.value })} />
          </label>
          <label className="program-form-wide">
            Deskripsi (opsional)
            <textarea className="field-control min-h-24" value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </label>
          {unit && (
            <label className="program-form-wide">
              Status unit
              <select className="field-control min-h-11" value={form.status} aria-describedby="unit-status-help"
                onChange={(event) => setForm({ ...form, status: event.target.value as OrganizationStatus })}>
                <option value="active">Aktif</option>
                <option value="archived">Diarsipkan</option>
              </select>
              <span className="text-xs text-muted-foreground" id="unit-status-help">Unit aktif tersedia untuk program dan penetapan akses admin baru.</span>
            </label>
          )}
        </fieldset>
        <div className="wizard-footer">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
          <Button type="submit" disabled={busy}>{busy ? "Menyimpan…" : "Simpan unit"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function UnitGovernancePage() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [organizationName, setOrganizationName] = useState("");
  const [editing, setEditing] = useState<Unit | "new" | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [savingOrganization, setSavingOrganization] = useState(false);
  const [organizationError, setOrganizationError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      supabase.from("organizations").select(organizationFields).order("name").abortSignal(controller.signal),
      supabase.from("units").select(unitFields).order("name").order("code").abortSignal(controller.signal),
    ]).then(([organizationResult, unitResult]) => {
      if (controller.signal.aborted) return;
      const failed = Boolean(organizationResult.error || unitResult.error);
      setLoadError(failed);
      if (!failed) {
        setOrganizations((organizationResult.data ?? []) as Organization[]);
        setUnits((unitResult.data ?? []) as unknown as Unit[]);
      }
      setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  const canAddUnit = !loading && !loadError && organizations.some(({ status }) => status === "active");

  async function createOrganization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingOrganization) return;
    setMessage("");
    setOrganizationError("");
    const name = organizationName.trim();
    if (!name) {
      setOrganizationError("Isi nama organisasi.");
      return;
    }
    setSavingOrganization(true);
    try {
      const { data, error } = await supabase.from("organizations").insert({ name }).select(organizationFields).single();
      if (error || !data) throw new Error("Organisasi belum tersimpan.");
      setOrganizations((current) => [...current, data as Organization].sort((a, b) => a.name.localeCompare(b.name, "id")));
      setOrganizationName("");
      setMessage("Organisasi berhasil ditambahkan. Anda bisa membuat unit di organisasi ini.");
    } catch {
      setOrganizationError("Organisasi belum tersimpan. Coba simpan lagi.");
    } finally {
      setSavingOrganization(false);
    }
  }

  return (
    <div className="page-stack">
      <header className="program-directory-header">
        <div className="program-workspace-identity">
          <span className="program-workspace-icon"><Building2 aria-hidden="true" /></span>
          <div>
            <h1>Organisasi &amp; Unit</h1>
            <p>Kelola unit yang digunakan saat membuat program.</p>
          </div>
        </div>
        <div className="program-workspace-actions">
          <Button asChild variant="outline">
            <Link to="/system/program"><ArrowLeft size={16} aria-hidden="true" /> Program &amp; Kurikulum</Link>
          </Button>
          <Button onClick={() => setEditing("new")} disabled={!canAddUnit}><Plus size={16} aria-hidden="true" /> Tambah unit</Button>
        </div>
      </header>

      {message && <p className="program-result" role="status">{message}</p>}
      {loadError && (
        <div className="program-error flex flex-wrap items-center justify-between gap-3" role="alert">
          <span>Daftar organisasi dan unit belum dapat dimuat.</span>
          <Button type="button" variant="outline" onClick={() => {
            setLoadError(false);
            setLoading(true);
            setRevision((current) => current + 1);
          }}>Coba lagi</Button>
        </div>
      )}

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Daftar unit</CardTitle>
            <CardDescription>Untuk menetapkan akses admin ke unit, buka <Link to="/system/pengguna" className="font-medium text-primary underline underline-offset-2">Akses &amp; Pengguna</Link>.</CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? <p className="text-sm text-muted-foreground" role="status">Memuat daftar unit…</p> : !loadError && (
              units.length === 0 ? (
                <EmptyState title="Belum ada unit" description={canAddUnit ? "Tambahkan unit pengelola pertama." : "Buat organisasi dahulu, lalu tambahkan unit."} />
              ) : (
                <ul className="divide-y divide-border">
                  {units.map((unit) => (
                    <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0" key={unit.id}>
                      <div className="min-w-0 flex-1 basis-48 break-words">
                        <p className="font-semibold">{unit.name}</p>
                        <p className="text-sm text-muted-foreground">{[unit.code, unit.organizations?.name].filter(Boolean).join(" · ")}</p>
                        {unit.description && <p className="mt-1 text-sm text-muted-foreground">{unit.description}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={unit.status === "active" ? "default" : "secondary"}>{unit.status === "active" ? "Aktif" : "Diarsipkan"}</Badge>
                        <Button type="button" variant="outline" className="min-h-11" aria-label={"Ubah unit " + unit.name} onClick={() => setEditing(unit)}>
                          <Pencil size={15} aria-hidden="true" /> Ubah
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Organisasi</CardTitle>
            <CardDescription>Satu organisasi dapat menaungi beberapa unit.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {organizations.length > 0 && (
              <ul className="space-y-2">
                {organizations.map(({ id, name, status }) => (
                  <li className="flex items-start justify-between gap-2 text-sm" key={id}>
                    <span className="min-w-0 break-words">{name}</span>
                    {status === "archived" && <Badge variant="secondary">Diarsipkan</Badge>}
                  </li>
                ))}
              </ul>
            )}
            <form className="grid gap-3" onSubmit={(event) => void createOrganization(event)}>
              <label className="grid gap-2 text-sm font-medium">
                Nama organisasi baru
                <Input required className="min-h-11" value={organizationName} disabled={savingOrganization}
                  placeholder="Yayasan Pendidikan Ihsanul Adab" onChange={(event) => setOrganizationName(event.target.value)} />
              </label>
              {organizationError && <p className="program-error" role="alert">{organizationError}</p>}
              <Button variant="outline" className="min-h-11 justify-self-start" disabled={loading || loadError || savingOrganization} type="submit">
                {savingOrganization ? "Menyimpan…" : "Tambah organisasi"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
      {editing && (
        <UnitEditor
          unit={editing === "new" ? undefined : editing}
          organizations={organizations}
          onClose={() => setEditing(null)}
          onSaved={(unit) => {
            setUnits((current) => [...current.filter(({ id }) => id !== unit.id), unit].sort((a, b) => a.name.localeCompare(b.name, "id")));
            setMessage(editing === "new" ? "Unit berhasil ditambahkan dan tersedia di form program." : "Perubahan unit tersimpan.");
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
