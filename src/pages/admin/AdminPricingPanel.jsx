import { useEffect, useMemo, useState } from "react";
import { updatePricingRule, validatePricingRules } from "../../admin/pricingRules.js";
import { fetchAdminFarePricingRecord, saveAdminFarePricingRules } from "../../services/farePricingService";

const VEHICLES = [["dzire", "Sedan"], ["ertiga", "SUV"]];
const MENUS = [
  { id: "daily", label: "Daily Rides", help: "Set city ride rates for Sedan and SUV." },
  { id: "hourly", label: "Hourly Rental", help: "Set each rental package price by vehicle." },
  { id: "outstation", label: "Outstation", help: "Set one-way and round-trip rates separately." },
];

export default function AdminPricingPanel() {
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState(null);
  const [activeMenu, setActiveMenu] = useState("daily");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const next = await fetchAdminFarePricingRecord();
      setRecord(next);
      setDraft(structuredClone(next.rules));
    } catch (cause) {
      setError(cause.message || "Pricing rules could not be loaded. Check your admin session and pricing setup.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  const validationError = useMemo(() => draft ? validatePricingRules(draft) : "", [draft]);
  const hasChanges = useMemo(() => Boolean(record && draft && JSON.stringify(record.rules) !== JSON.stringify(draft)), [record, draft]);

  async function save(event) {
    event.preventDefault();
    setError("");
    setSuccess("");
    const invalid = validatePricingRules(draft);
    if (invalid) { setError(invalid); return; }
    setSaving(true);
    try {
      const updated = await saveAdminFarePricingRules(draft);
      setRecord(updated);
      setDraft(structuredClone(updated.rules));
      setSuccess("Prices saved. New fare estimates will use these rates.");
    } catch (cause) {
      setError(cause.message || "Prices could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function input(path, label, value, { min = 0, step = "1", suffix = "" } = {}) {
    return <label className="admin-price-field" key={path.join("-")}>
      <span>{label}</span>
      <div className="admin-price-input-wrap">{suffix === "₹" && <span aria-hidden="true">₹</span>}<input type="number" inputMode="decimal" min={min} step={step} required value={value ?? ""} onChange={(event) => setDraft((current) => updatePricingRule(current, path, event.target.value === "" ? "" : Number(event.target.value)))} /></div>
    </label>;
  }

  if (loading) return <section className="admin-panel admin-pricing-card" role="status">Loading prices…</section>;
  if (!draft) return <section className="admin-panel admin-pricing-card"><div className="admin-notice"><strong>Prices unavailable</strong><span>{error}</span></div><button type="button" className="admin-secondary" onClick={() => void load()}>Retry</button></section>;

  const menu = MENUS.find(({ id }) => id === activeMenu);
  return <form className="admin-pricing-page admin-menu-pricing" onSubmit={save}>
    <section className="admin-panel admin-pricing-toolbar">
      <div><span className="admin-eyebrow">SIMPLE PRICE CONTROLS</span><h2>Set prices by menu</h2><p>Choose a booking menu, update its Sedan or SUV rates, then save once.</p></div>
      <div className="admin-pricing-toolbar-actions">
        <button type="button" className="admin-secondary" onClick={() => { setDraft(structuredClone(record.rules)); setError(""); setSuccess(""); }} disabled={!hasChanges || saving}>Discard</button>
        <button className="admin-primary" type="submit" disabled={saving || !hasChanges || Boolean(validationError)}>{saving ? "Saving…" : "Save prices"}</button>
      </div>
    </section>

    {error && <p className="admin-error" role="alert">{error}</p>}
    {success && <p className="admin-feedback" role="status">{success}</p>}
    {hasChanges && !validationError && <p className="admin-pricing-dirty" role="status">Unsaved price changes. Save prices to apply them.</p>}
    {validationError && <p className="admin-error" role="alert">{validationError}</p>}

    <nav className="admin-price-menu-tabs" aria-label="Booking menu prices">
      {MENUS.map(({ id, label }) => <button key={id} type="button" className={activeMenu === id ? "selected" : ""} aria-pressed={activeMenu === id} onClick={() => setActiveMenu(id)}>{label}<span aria-hidden="true">›</span></button>)}
    </nav>

    <section className="admin-panel admin-menu-price-panel" aria-live="polite">
      <div className="admin-menu-price-heading"><div><span className="admin-eyebrow">{menu.label.toUpperCase()}</span><h3>{menu.label} prices</h3><p>{menu.help}</p></div></div>

      {activeMenu === "daily" && <>
        <div className="admin-pricing-fields admin-menu-shared-fields">
          {input(["tariff", "dailyMinimumKm"], "Minimum billable distance · km", draft.tariff.dailyMinimumKm ?? 1, { min: 1, step: "0.1", suffix: "km" })}
          <p className="admin-menu-price-help">Daily ride fares use at least this distance, multiplied by the selected Sedan or SUV rate. Any vehicle minimum fare still applies.</p>
        </div>
        <div className="admin-price-cards">
          {VEHICLES.map(([id, label]) => <article className="admin-price-vehicle" key={id}><h4>{label}</h4><div className="admin-pricing-fields">
            {input(["vehicles", id, "shortTripPerKm"], "Short city ride · per km", draft.vehicles[id].shortTripPerKm, { step: "0.01" })}
            {input(["vehicles", id, "perKm"], "Daily ride · per km", draft.vehicles[id].perKm, { step: "0.01" })}
          </div></article>)}
        </div>
        <div className="admin-menu-price-note">Short city rate is used for trips under 20 km. Longer daily rides use the daily rate.</div>
      </>}

      {activeMenu === "hourly" && <>
        <div className="admin-price-cards">
          {VEHICLES.map(([id, label]) => <article className="admin-price-vehicle" key={id}><h4>{label}</h4><div className="admin-pricing-fields">
            {[4, 8, 12].map((hours) => input(["vehicles", id, "localPackages", hours], `${hours}-hour package`, draft.vehicles[id].localPackages[hours], { step: "0.01" }))}
            {input(["vehicles", id, "extraHourRate"], "Each extra hour", draft.vehicles[id].extraHourRate, { step: "0.01" })}
          </div></article>)}
        </div>
        <div className="admin-menu-price-shared">Included distance: {draft.tariff.localKmPerHour} km per hour. Shorter and in-between packages are calculated from these rates.</div>
      </>}

      {activeMenu === "outstation" && <>
        <div className="admin-pricing-fields admin-menu-shared-fields">
          {input(["tariff", "oneWayMinimumKm"], "One-way minimum distance · km", draft.tariff.oneWayMinimumKm, { min: 1, suffix: "km" })}
          {input(["tariff", "roundTripMinimumKmPerDay"], "Round-trip minimum per day · km", draft.tariff.roundTripMinimumKmPerDay, { min: 1, suffix: "km" })}
        </div>
        <div className="admin-price-cards">
          {VEHICLES.map(([id, label]) => <article className="admin-price-vehicle" key={id}><h4>{label}</h4><div className="admin-pricing-fields">
            {input(["vehicles", id, "outstationOneWayPerKm"], "One-way · per km", draft.vehicles[id].outstationOneWayPerKm, { step: "0.01" })}
            {input(["vehicles", id, "outstationRoundTripPerKm"], "Round trip · per km", draft.vehicles[id].outstationRoundTripPerKm, { step: "0.01" })}
            {input(["vehicles", id, "driverAllowancePerDay"], "Driver allowance · after 12h / 24h", draft.vehicles[id].driverAllowancePerDay, { step: "0.01" })}
          </div></article>)}
        </div>
        <div className="admin-menu-price-note">For outstation cab bookings, driver allowance starts after 12 hours, then applies for each additional 24 hours. Temple tours and tour package estimates also use these outstation rates; tolls are estimated separately from the mapped route.</div>
      </>}
    </section>

    {record?.updated_at && <p className="admin-pricing-updated">Last saved {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(record.updated_at))}</p>}
  </form>;
}
