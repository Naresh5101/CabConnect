import { useCallback, useEffect, useMemo, useState } from "react";
import { APPLICATION_STATUSES } from "../../drivers/driverRegistrationUtils.js";
import { supabaseConfigured } from "../../lib/supabase";
import { useAdminAccess } from "../../hooks/useAdminAccess";
import { createTourPackage, deleteCabBookingRequest, deleteTourPackage, fetchAdminCustomerRequests, fetchAdminDriverApplications, fetchAdminTourPackages, updateCustomerRequest, updateDriverApplication, updateTourPackage } from "../../services/adminDataService";
import { signInAdmin, signOutAdmin } from "../../services/adminAuthService";
import { environment } from "../../config/environment";
import AdminWorkspace from "../../layouts/AdminWorkspace.jsx";
import AdminPricingPanel from "./AdminPricingPanel.jsx";
import AdminRequestDetail from "./AdminRequestDetail.jsx";
import AdminRequestTable from "./AdminRequestTable.jsx";
import { temples } from "../../temples/templeData.js";
import PageMeta from "../../components/PageMeta.jsx";
import { ADMIN_REQUEST_SECTIONS, countAttachmentVehicles, filterCabBookingsByCategory, getAdminRequestCategory, getPackageUnavailableMessage, normalizeRequestData, pickRequestValue, requestStatusClass } from "./adminRequestPresentation.js";
import "./adminDashboard.css";

const REQUEST_STATUSES = ["New", "Reviewing", "Quoted", "Contacted", "On hold", "Approved", "Cancelled", "Completed", "Confirmed", "Rejected"];
const REQUEST_LABELS = { cab_booking: "Cab bookings", tour_quote: "Tour package enquiries", temple_tour: "Temple tour requests", cab_attachment: "Cab attachments" };
const REQUEST_SECTION_TYPES = Object.fromEntries(Object.entries(ADMIN_REQUEST_SECTIONS).map(([type, section]) => [section, type]));
const REQUEST_SECTIONS = new Set(Object.keys(REQUEST_SECTION_TYPES));
const CAB_SERVICE_SECTIONS = { "cab-daily": "daily", "cab-outstation-oneway": "oneway", "cab-outstation-roundtrip": "roundtrip", "cab-rentals": "rentals" };
const CAB_SERVICE_LABELS = { "cab-daily": "Daily rides", "cab-outstation-oneway": "Outstation one-way", "cab-outstation-roundtrip": "Outstation round-trip", "cab-rentals": "Hourly Rental" };
const localAdminPreview = environment.isDevelopment;
const SECTION_ITEMS = [
  ["overview", "Overview", "⌂"],
  ["cab-bookings", "All cab bookings", "↗"],
  ["cab-daily", "Daily rides", "⌂"],
  ["cab-outstation-oneway", "Outstation one-way", "⇢"],
  ["cab-outstation-roundtrip", "Outstation round-trip", "↩"],
  ["cab-rentals", "Hourly Rental", "◷"],
  ["enquiries", "Tour package enquiries", "◉"],
  ["drivers", "Driver registrations", "♙"],
  ["attachments", "Attached cabs / vehicles", "▣"],
  ["temple-tours", "Temple tours", "⌖"],
  ["packages", "Tour packages", "▧"],
  ["pricing", "Fare & pricing rules", "₹"],
  ["reports", "Reports", "▤"],
  ["settings", "Settings", "⚙"],
];
const PAGE_SIZE = 25;
const prettyDate = (value) => value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";
const requestTitle = (type) => REQUEST_LABELS[type] || type?.replaceAll("_", " ") || "Customer request";
const PAGE_TOGGLE_ITEMS = [
  ["temple_tours_enabled", "Temple Tours", "Temple tour route and navigation"],
  ["tour_packages_enabled", "Tour Packages", "Tour package routes and catalogue"],
  ["driver_registration_enabled", "Driver Registration", "Driver application page"],
  ["cab_attachment_enabled", "Cab Attachment", "Cab and vehicle attachment page"],
];
const SETTINGS_MENU_ITEMS = [["booking", "Cab bookings", "⌁"], ["pages", "Website pages", "▤"], ["temples", "Temple catalogue", "⌖"], ["access", "Access & data", "⚙"]];
const BOOKING_CATEGORY_ITEMS = [
  ["daily", "Daily rides", "Chennai point-to-point bookings"],
  ["rentals", "Hourly Rental", "Book a cab by the hour"],
  ["oneway", "Outstation one way", "One-way journeys outside Chennai"],
  ["roundtrip", "Outstation round trip", "Outbound journeys with return travel"],
];

export default function DriverAdmin({ pageSettings = {}, bookingCategories = {}, unpublishedTempleIds = [], bookingSettingsReady = false, bookingSettingsMessage = "", onPageSettingEnabledChange = () => {}, onBookingCategoryEnabledChange = () => {}, onTemplePublishedChange = async () => {} }) {
  const { user, setUser, authReady, dashboardAccess } = useAdminAccess(localAdminPreview);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [localLoginOpen, setLocalLoginOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dataErrors, setDataErrors] = useState({});
  const [section, setSection] = useState("overview");
  const [settingsView, setSettingsView] = useState("booking");
  const [applications, setApplications] = useState([]);
  const [requests, setRequests] = useState([]);
  const [packages, setPackages] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState("");
  const [experience, setExperience] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [requestSort, setRequestSort] = useState({ field: "created_at", direction: "desc" });
  const [packageEditor, setPackageEditor] = useState(null);
  const [packageSaving, setPackageSaving] = useState(false);
  const [bookingSaving, setBookingSaving] = useState(false);
  const [bookingSaveError, setBookingSaveError] = useState("");
  const [bookingSaveSuccess, setBookingSaveSuccess] = useState("");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const accountLabel = user?.email || (localAdminPreview ? "Local developer" : "Administrator");
  const localDataUnavailable = localAdminPreview && !user;

  async function signIn(event) {
    event.preventDefault(); setLoading(true); setLoginError("");
    try {
      if (!supabaseConfigured) throw new Error("Supabase is not configured. Set the public URL and key in .env.local.");
      const admin = await signInAdmin(email, password);
      setUser(admin); setPassword("");
    } catch (cause) { setLoginError(cause.message || "Could not sign in. Check your credentials and try again."); }
    finally { setLoading(false); }
  }

  async function signOut() {
    try {
      await signOutAdmin();
      setUser(null); setApplications([]); setRequests([]); setPackages([]);
    } catch (cause) { setError(cause.message || "Unable to sign out."); }
  }

  async function changePageAvailability(key, enabled) {
    setBookingSaving(true);
    setBookingSaveError("");
    setBookingSaveSuccess("");
    try {
      const scope = await onPageSettingEnabledChange(key, enabled);
      setBookingSaveSuccess(scope === "local" ? "Saved for this local browser preview." : "Saved to the website. The change applies across the site.");
    } catch (cause) {
      setBookingSaveError(cause.message || "Could not save booking availability.");
    } finally {
      setBookingSaving(false);
    }
  }

  async function changeRideCategory(key, enabled) {
    setBookingSaving(true);
    setBookingSaveError("");
    setBookingSaveSuccess("");
    try {
      const scope = await onBookingCategoryEnabledChange(key, enabled);
      setBookingSaveSuccess(scope === "local" ? "Saved for this local browser preview." : "Saved to the website. This ride category is updated for visitors across the site.");
    } catch (cause) {
      setBookingSaveError(cause.message || "Could not save this ride category.");
    } finally {
      setBookingSaving(false);
    }
  }

  async function changeTemplePublished(templeId, published) {
    setBookingSaving(true);
    setBookingSaveError("");
    setBookingSaveSuccess("");
    try {
      await onTemplePublishedChange(templeId, published);
      setBookingSaveSuccess(published ? "Temple published on the website." : "Temple unpublished from the website.");
    } catch (cause) {
      setBookingSaveError(cause.message || "Could not update temple publishing status.");
    } finally {
      setBookingSaving(false);
    }
  }

  const loadAll = useCallback(async () => {
    if (!dashboardAccess) return;
    setLoading(true); setError("");
    if (localAdminPreview && !user) {
      const message = "Sign in with an authorized administrator account to view private records. The local preview does not have access to customer requests.";
      setDataErrors({ requests: message, drivers: message, packages: message });
      setLoading(false);
      return;
    }
    if (!supabaseConfigured) {
      const message = "Supabase is not configured. Add the public URL and key in .env.local to load dashboard data.";
      setDataErrors({ requests: message, drivers: message, packages: message });
      setLoading(false);
      return;
    }
    const results = await Promise.allSettled([
      fetchAdminCustomerRequests(),
      fetchAdminDriverApplications(),
      fetchAdminTourPackages(),
    ]);
    const labels = ["requests", "drivers", "packages"];
    const setters = [setRequests, setApplications, setPackages];
    const nextErrors = {};
    results.forEach((result, index) => {
      const key = labels[index];
      if (result.status === "fulfilled") setters[index](result.value);
      else nextErrors[key] = result.status === "rejected" ? result.reason?.message : result.value?.error?.message;
    });
    setDataErrors(nextErrors);
    setLoading(false);
  }, [dashboardAccess, user]);

  useEffect(() => {
    if (!dashboardAccess) return undefined;
    const timer = window.setTimeout(() => { void loadAll(); }, 0);
    return () => window.clearTimeout(timer);
  }, [dashboardAccess, user, loadAll]);

  useEffect(() => {
    if (!dashboardAccess || !user) return undefined;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void loadAll(); }, 30000);
    const refreshOnFocus = () => { if (document.visibilityState === "visible") void loadAll(); };
    window.addEventListener("focus", refreshOnFocus);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refreshOnFocus); };
  }, [dashboardAccess, user, loadAll]);

  const updateRecord = useCallback(async (table, idField, id, patch, setter, rows) => {
    setError("");
    try {
      const updated = table === "driver_applications"
        ? await updateDriverApplication(id, patch)
        : table === "customer_requests"
          ? await updateCustomerRequest(id, patch)
          : await updateTourPackage(id, patch);
      setter(rows.map((row) => row[idField] === id ? { ...row, ...updated } : row));
      return updated;
    } catch (cause) { setError(cause.message || "Unable to save that change."); throw cause; }
  }, []);

  const deleteCabBooking = useCallback(async (requestId) => {
    await deleteCabBookingRequest(requestId);
    setRequests((rows) => rows.filter((row) => row.request_id !== requestId));
    setSelectedId((current) => current === requestId ? "" : current);
  }, []);

  const filteredApplications = useMemo(() => {
    const term = search.trim().toLowerCase();
    return applications.filter((item) => (!term || `${item.full_name} ${item.mobile} ${item.whatsapp}`.toLowerCase().includes(term))
      && (!location.trim() || item.city_area.toLowerCase().includes(location.trim().toLowerCase()))
      && (experience === "" || item.experience_years === Number(experience))
      && (!status || item.status === status));
  }, [applications, search, location, experience, status]);

  const filteredRequests = useMemo(() => {
    const term = search.trim().toLowerCase();
    return requests.filter((item) => (item.request_type === "cab_booking" || item.request_type === "tour_quote" || item.request_type === "temple_tour")
      && (!term || `${item.customer_name} ${item.mobile} ${JSON.stringify(item.request_data || {})}`.toLowerCase().includes(term))
      && (!status || item.status === status));
  }, [requests, search, status]);

  const filteredAttachments = useMemo(() => {
    const term = search.trim().toLowerCase();
    return requests.filter((item) => item.request_type === "cab_attachment"
      && (!term || `${item.customer_name} ${item.mobile} ${JSON.stringify(item.request_data || {})}`.toLowerCase().includes(term))
      && (!status || item.status === status));
  }, [requests, search, status]);

  const filteredPackages = useMemo(() => {
    const term = search.trim().toLowerCase();
    return packages.filter((item) => !term || `${item.name} ${item.state} ${item.slug}`.toLowerCase().includes(term));
  }, [packages, search]);

  const selectedDriver = applications.find((item) => item.application_id === selectedId);
  const selectedRequest = requests.find((item) => item.request_id === selectedId);
  const sectionRequestRows = useMemo(() => CAB_SERVICE_SECTIONS[section]
    ? filterCabBookingsByCategory(filteredRequests, CAB_SERVICE_SECTIONS[section])
    : REQUEST_SECTIONS.has(section)
      ? filteredRequests.filter((item) => item.request_type === REQUEST_SECTION_TYPES[section])
      : [], [filteredRequests, section]);
  const sortedRequestRows = useMemo(() => [...sectionRequestRows].sort((a, b) => {
    const key = requestSort.field;
    const dataA = normalizeRequestData(a.request_data);
    const dataB = normalizeRequestData(b.request_data);
    const value = (row, data) => key === "reference" ? row.request_id : key === "customer" ? row.customer_name : key === "mobile" ? row.mobile : key === "type" ? getAdminRequestCategory(row) : key === "pickup" ? pickRequestValue(data, "pickup", "startingLocation", "start", "city") || "" : key === "travelDate" ? pickRequestValue(data, "travelDate", "pickupDate", "date") || "" : key === "quote" ? row.quoted_amount ?? -1 : key === "status" ? row.status : row.created_at;
    const left = value(a, dataA); const right = value(b, dataB);
    const result = typeof left === "number" ? left - right : String(left).localeCompare(String(right), "en", { numeric: true, sensitivity: "base" });
    return requestSort.direction === "asc" ? result : -result;
  }), [sectionRequestRows, requestSort]);
  const newRequests = {
    "cab-bookings": requests.filter((item) => item.request_type === "cab_booking" && item.status === "New").length,
    "cab-daily": requests.filter((item) => item.request_type === "cab_booking" && item.status === "New" && getAdminRequestCategory(item) === "Daily ride").length,
    "cab-outstation-oneway": requests.filter((item) => item.request_type === "cab_booking" && item.status === "New" && getAdminRequestCategory(item) === "Outstation · One way").length,
    "cab-outstation-roundtrip": requests.filter((item) => item.request_type === "cab_booking" && item.status === "New" && getAdminRequestCategory(item) === "Outstation · Return").length,
    "cab-rentals": requests.filter((item) => item.request_type === "cab_booking" && item.status === "New" && getAdminRequestCategory(item) === "Hourly Rental").length,
    enquiries: requests.filter((item) => item.request_type === "tour_quote" && item.status === "New").length,
    "temple-tours": requests.filter((item) => item.request_type === "temple_tour" && item.status === "New").length,
    attachments: requests.filter((item) => item.request_type === "cab_attachment" && item.status === "New").length,
  };
  const newDrivers = applications.filter((item) => item.status === "New").length;
  const attachmentRequests = requests.filter((item) => item.request_type === "cab_attachment");
  const attachedVehicles = attachmentRequests.reduce((sum, item) => sum + countAttachmentVehicles(item.request_data), 0);
  const recentActivity = useMemo(() => [
    ...requests.map((item) => ({ ...item, kind: "request", key: item.request_id, label: requestTitle(item.request_type), person: item.customer_name })),
    ...applications.map((item) => ({ ...item, kind: "driver", key: item.application_id, label: "Driver application", person: item.full_name })),
  ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 7), [requests, applications]);

  if (!authReady) return <main className="admin-page"><div className="admin-loading">Checking administrator access…</div></main>;
  if (!dashboardAccess) return <main className="admin-page"><section className="admin-login"><a className="admin-brand" href="/#home"><span className="admin-brand-mark">C+</span><span><strong>CabConnect</strong><small>CHENNAI · ADMIN</small></span></a><span className="admin-eyebrow">PRIVATE OPERATIONS</span><h1>Your business,<br /><em>in one place.</em></h1><p>Sign in with an authorised administrator account to manage bookings, tour enquiries, drivers and packages.</p><form onSubmit={signIn}><label>Email<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>{loginError && <p className="admin-error" role="alert">{loginError}</p>}<button className="admin-primary" disabled={loading}>{loading ? "Signing in…" : "Sign in securely"}<span>↗</span></button></form><small className="admin-login-foot">Administrator access is protected by Supabase Auth and database row-level security.</small></section></main>;

  const isRequestSection = REQUEST_SECTIONS.has(section) || Boolean(CAB_SERVICE_SECTIONS[section]);
  const sectionError = isRequestSection || section === "attachments" ? dataErrors.requests : section === "drivers" ? dataErrors.drivers : section === "packages" ? dataErrors.packages : "";
  const visibleCount = isRequestSection ? sectionRequestRows.length : section === "drivers" ? filteredApplications.length : section === "attachments" ? filteredAttachments.length : section === "packages" ? filteredPackages.length : 0;
  const hourOfDay = new Date().getHours();
  const greeting = hourOfDay < 12 ? "Good morning." : hourOfDay < 17 ? "Good afternoon." : "Good evening.";
  const pageTitle = section === "overview" ? greeting : SECTION_ITEMS.find(([id]) => id === section)?.[1];
  const requestSectionTitle = CAB_SERVICE_LABELS[section] || REQUEST_LABELS[REQUEST_SECTION_TYPES[section]];
  const pageDescription = section === "overview" ? "Here’s what’s happening across your CabConnect business." : section === "attachments" ? "Review vehicle owner details, fleet information and attachment requests." : isRequestSection ? `Review ${requestSectionTitle.toLowerCase()} with the customer, trip and quote details together.` : section === "drivers" ? "Review, contact and manage driver hiring applications." : section === "reports" ? "Explore summaries calculated from submitted customer and driver records." : section === "pricing" ? "Manage the database-backed rates used by future fare estimates." : section === "settings" ? "Manage local booking availability and review administrator access for this workspace." : "Create, edit and publish the tour catalogue shown on your website.";
  return <AdminWorkspace section={section} items={SECTION_ITEMS} localPreview={localAdminPreview} accountLabel={accountLabel} newRequests={newRequests} loading={loading} onNavigate={(id) => { setSection(id); setSelectedId(""); setSearch(""); setStatus(""); setPage(1); }} onRefresh={() => void loadAll()} onSignOut={() => void signOut()}>
    <PageMeta title="CabConnect Admin" description="Private CabConnect administration." path="/admin" noIndex />
    <div className="admin-content">
      <div className="admin-page-heading"><div><span className="admin-eyebrow">CABCONNECT CHENNAI · ADMIN</span><h1>{pageTitle}</h1><p>{pageDescription}</p></div><span className="admin-date-chip">{new Intl.DateTimeFormat("en-IN", { dateStyle: "full" }).format(new Date())}</span></div>
      {localAdminPreview && <section className="admin-notice admin-dev-access" aria-label="Local development access"><strong>Local development preview</strong><span>This bypass opens the dashboard shell only. Supabase RLS still protects private records and admin changes. Production builds require administrator authentication.</span>{user ? <><span>Connected as {user.email}. Database access is still checked by the trusted driver_admin role and RLS.</span><button type="button" className="admin-dev-connect" onClick={() => void signOut()}>Sign out of admin account</button></> : <><button type="button" className="admin-dev-connect" onClick={() => { setLocalLoginOpen((open) => !open); setLoginError(""); }}>{localLoginOpen ? "Close admin sign-in" : "Sign in to load private records"}</button>{localLoginOpen && <form className="admin-dev-signin" onSubmit={signIn}><label>Email<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>{loginError && <p className="admin-error" role="alert">{loginError}</p>}<button className="admin-primary" disabled={loading}>{loading ? "Signing in…" : "Connect authorised account"}<span>↗</span></button><small>Only an account with trusted app_metadata role driver_admin can access private records.</small></form>}</>}</section>}
      {error && <p className="admin-error" role="alert">{error}</p>}
      {localDataUnavailable
        ? <div className="admin-notice" role="status"><strong>Administrator sign-in required</strong><span>Sign in with an authorized admin account to check bookings and other private records. The local preview cannot read them anonymously.</span></div>
        : Object.entries(dataErrors).filter(([key]) => section === "overview" || (key === "requests" && (isRequestSection || section === "attachments" || section === "reports")) || (key === "drivers" && (section === "drivers" || section === "reports")) || (key === "packages" && (section === "packages" || section === "reports"))).map(([key, message]) => <div className="admin-notice" role="status" key={key}><strong>{key === "packages" ? "Tour catalogue unavailable" : key === "drivers" ? "Driver applications unavailable" : "Customer request inbox unavailable"}</strong><span>{message || "The database may not have this feature’s migration yet."}</span></div>)}

      {section === "overview" && <>
        <div className="admin-stat-grid">
          <button type="button" className="admin-stat-card admin-stat-dark" onClick={() => setSection("enquiries")}><span className="admin-stat-top"><small>Tour package enquiries</small><i>↗</i></span><strong>{dataErrors.requests ? "—" : requests.filter((item) => item.request_type === "tour_quote").length}</strong><span className="admin-stat-foot">{dataErrors.requests ? "Sign in to view private records" : `${newRequests.enquiries} need attention`}</span><span className="admin-stat-icon">↗</span></button>
          <button type="button" className="admin-stat-card" onClick={() => setSection("cab-bookings")}><span className="admin-stat-top"><small>Cab bookings</small><i>⌁</i></span><strong>{dataErrors.requests ? "—" : requests.filter((item) => item.request_type === "cab_booking").length}</strong><span className="admin-stat-foot">{dataErrors.requests ? "Sign in to view private records" : `${newRequests["cab-bookings"]} awaiting review`}</span><span className="admin-stat-icon">⌁</span></button>
          <button type="button" className="admin-stat-card" onClick={() => setSection("drivers")}><span className="admin-stat-top"><small>Driver registrations</small><i>♙</i></span><strong>{dataErrors.drivers ? "—" : applications.length}</strong><span className="admin-stat-foot">{dataErrors.drivers ? "Unavailable until sign-in" : `${newDrivers} new applications`}</span><span className="admin-stat-icon">♙</span></button>
          <button type="button" className="admin-stat-card" onClick={() => setSection("attachments")}><span className="admin-stat-top"><small>Attached cabs</small><i>▣</i></span><strong>{dataErrors.requests ? "—" : attachmentRequests.length}</strong><span className="admin-stat-foot">{dataErrors.requests ? "Unavailable" : `${attachedVehicles} vehicle${attachedVehicles === 1 ? "" : "s"} submitted`}</span><span className="admin-stat-icon">▣</span></button>
          <button type="button" className="admin-stat-card" onClick={() => setSection("packages")}><span className="admin-stat-top"><small>Tour packages</small><i>▧</i></span><strong>{dataErrors.packages ? "—" : packages.length}</strong><span className="admin-stat-foot">{dataErrors.packages ? "Unavailable until sign-in" : `${packages.filter((item) => item.is_published).length} published on website`}</span><span className="admin-stat-icon">▧</span></button>
        </div>
        <div className="admin-overview-grid"><section className="admin-panel admin-activity"><div className="admin-panel-head"><div><span className="admin-eyebrow">LATEST UPDATES</span><h2>Recent activity</h2></div><button type="button" onClick={() => setSection("cab-bookings")}>Open bookings <span>↗</span></button></div>
          {recentActivity.length ? <div className="admin-activity-list">{recentActivity.map((item) => <button type="button" className="admin-activity-row" key={item.key} onClick={() => { setSection(item.kind === "driver" ? "drivers" : item.request_type === "cab_booking" ? "cab-bookings" : item.request_type === "temple_tour" ? "temple-tours" : item.request_type === "cab_attachment" ? "attachments" : "enquiries"); setSelectedId(item.key); }}><span className={`admin-activity-symbol ${item.kind === "driver" ? "driver" : "request"}`}>{item.kind === "driver" ? "♙" : "↗"}</span><span className="admin-activity-copy"><strong>{item.person}</strong><small>{item.label}</small></span><span className="admin-activity-time">{prettyDate(item.created_at)}</span><span className="admin-activity-arrow">→</span></button>)}</div> : <EmptyState title={dataErrors.requests || dataErrors.drivers ? "Private activity unavailable" : "No recent submissions"} detail={dataErrors.requests || dataErrors.drivers ? "Sign in with an authorized administrator account to load booking and driver activity." : "New bookings, enquiries and driver applications will appear here."} />}
        </section><section className="admin-panel admin-quick-panel"><span className="admin-eyebrow">QUICK ACCESS</span><h2>Keep things moving.</h2><p>Jump to the work that needs your attention.</p><button type="button" className="admin-quick-link" onClick={() => { setSection("cab-bookings"); setStatus("New"); }}><span><b>{dataErrors.requests ? "—" : newRequests["cab-bookings"]}</b><small>New bookings</small></span><i>↗</i></button><button type="button" className="admin-quick-link" onClick={() => { setSection("drivers"); setStatus("New"); }}><span><b>{dataErrors.drivers ? "—" : newDrivers}</b><small>New driver registrations</small></span><i>↗</i></button><div className="admin-quick-note"><span>i</span><p>Private customer and driver data is protected by Supabase RLS and the trusted <strong>driver_admin</strong> role.</p></div></section></div>
      </>}

      {section === "reports" && <ReportsPanel requests={requests} applications={applications} packages={packages} errors={dataErrors} from={reportFrom} to={reportTo} setFrom={setReportFrom} setTo={setReportTo} />}
      {section === "pricing" && <AdminPricingPanel />}
      {section === "settings" && <section className="admin-settings-page">
        <nav className="admin-settings-nav" aria-label="Settings sections">
          {SETTINGS_MENU_ITEMS.map(([id, label, icon]) => <button type="button" key={id} className={settingsView === id ? "selected" : ""} aria-current={settingsView === id ? "page" : undefined} onClick={() => setSettingsView(id)}><span>{icon}</span>{label}<b>→</b></button>)}
        </nav>
        <div className="admin-settings-content">
          {settingsView === "booking" && <article className="admin-panel admin-settings-card">
            <span className="admin-eyebrow">WEBSITE CONTROLS</span><h2>Cab booking</h2>
            <p>Switch the full booking form on or off, or manage each ride category separately.</p>
            <div className="admin-booking-settings-list">
              <div className="admin-booking-setting admin-booking-master"><div><strong>Book a Cab section</strong><small>Show or hide the full booking form and its links throughout the website.</small></div><label className="admin-switch"><span className="sr-only">Enable Book a Cab section</span><input type="checkbox" checked={pageSettings.booking_enabled !== false} disabled={!bookingSettingsReady || bookingSaving} onChange={(event) => void changePageAvailability("booking_enabled", event.target.checked)} /><span aria-hidden="true" /></label></div>
              <h3 className="admin-settings-subheading">Ride categories</h3>
              {BOOKING_CATEGORY_ITEMS.map(([key, label, description]) => (
                <div className="admin-booking-setting" key={key}>
                  <div><strong>{label}</strong><small>{description}</small></div>
                  <label className="admin-switch"><span className="sr-only">Enable {label}</span><input type="checkbox" checked={bookingCategories[key] !== false} disabled={!bookingSettingsReady || bookingSaving || pageSettings.booking_enabled === false} onChange={(event) => void changeRideCategory(key, event.target.checked)} /><span aria-hidden="true" /></label>
                </div>
              ))}
            </div>
          </article>}
          {settingsView === "pages" && <article className="admin-panel admin-settings-card"><span className="admin-eyebrow">WEBSITE CONTROLS</span><h2>Website pages</h2><p>Choose which public pages are available to visitors.</p><div className="admin-booking-settings-list">{PAGE_TOGGLE_ITEMS.map(([key, label, description]) => <div className="admin-booking-setting" key={key}><div><strong>{label}</strong><small>{description}</small></div><label className="admin-switch"><span className="sr-only">Enable {label}</span><input type="checkbox" checked={pageSettings[key] !== false} disabled={!bookingSettingsReady || bookingSaving} onChange={(event) => void changePageAvailability(key, event.target.checked)} /><span aria-hidden="true" /></label></div>)}</div></article>}
          {settingsView === "temples" && <article className="admin-panel admin-settings-card"><span className="admin-eyebrow">WEBSITE CONTENT</span><h2>Temple catalogue</h2><p>Publish or unpublish individual temples. Unpublished temples are removed from the public Temple Tours catalogue.</p><div className="admin-booking-settings-list">{temples.map((temple) => { const published = !unpublishedTempleIds.includes(temple.id); return <div className="admin-booking-setting" key={temple.id}><div><strong>{temple.name}</strong><small>{temple.town} · {temple.categories.map((category) => category.replaceAll("-", " ")).join(", ")}</small></div><button type="button" className="admin-secondary" disabled={!bookingSettingsReady || bookingSaving} onClick={() => void changeTemplePublished(temple.id, !published)}>{published ? "Unpublish" : "Publish"}</button></div>; })}</div></article>}
          {settingsView === "access" && <article className="admin-panel admin-settings-card"><span className="admin-eyebrow">ACCESS &amp; DATA</span><h2>Workspace settings</h2><p>Signed in as <strong>{user?.email || "Local development preview"}</strong>. Private tables continue to require the trusted driver_admin role and existing RLS policies.</p><div className="admin-settings-grid"><div><span>Customer requests</span><strong>public.customer_requests</strong></div><div><span>Driver registrations</span><strong>public.driver_applications</strong></div><div><span>Tour catalogue</span><strong>public.tour_packages</strong></div><div><span>Access model</span><strong>Supabase Auth + RLS</strong></div></div>{user && <button type="button" className="admin-secondary" onClick={() => void signOut()}>Sign out</button>}</article>}
          {bookingSettingsMessage && <p className="admin-booking-scope" role="status">{bookingSettingsMessage}</p>}
          {bookingSaveError && <p className="admin-error" role="alert">{bookingSaveError}</p>}
          {bookingSaveSuccess && <p className="admin-feedback" role="status">{bookingSaveSuccess}</p>}
        </div>
      </section>}

      {section !== "overview" && section !== "reports" && section !== "pricing" && section !== "settings" && <>
        <div className="admin-toolbar"><label className="admin-search"><span>⌕</span><input aria-label="Search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder={section === "packages" ? "Search package or destination" : section === "attachments" ? "Search owner, mobile, vehicle or location" : "Search name, phone or trip details"} /></label>
          {section === "drivers" && <><label className="admin-select"><span className="sr-only">Location filter</span><input aria-label="Location" value={location} onChange={(event) => { setLocation(event.target.value); setPage(1); }} placeholder="Location" /></label><label className="admin-select"><span className="sr-only">Experience filter</span><select aria-label="Experience" value={experience} onChange={(event) => { setExperience(event.target.value); setPage(1); }}><option value="">Any experience</option>{Array.from({ length: 61 }, (_, i) => i).map((years) => <option key={years} value={years}>{years} {years === 1 ? "year" : "years"}</option>)}</select></label></>}
          {section !== "packages" && <label className="admin-select"><span className="sr-only">Status</span><select aria-label="Status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="">All statuses</option>{(section === "drivers" ? APPLICATION_STATUSES : REQUEST_STATUSES).map((item) => <option key={item}>{item}</option>)}</select></label>}
          <span className="admin-result-count">{visibleCount} result{visibleCount === 1 ? "" : "s"}</span>
        </div>
        {section === "packages" ? <PackagesTable packages={filteredPackages} error={dataErrors.packages} onToggle={(item) => void updateRecord("tour_packages", "id", item.id, { is_published: !item.is_published }, setPackages, packages)} onEdit={(item) => setPackageEditor(item)} onCreate={() => setPackageEditor(newPackageDraft())} onDelete={async (item) => { if (!window.confirm(`Permanently delete ${item.name}? This cannot be undone.`)) return; try { await deleteTourPackage(item.id); setPackages((rows) => rows.filter((row) => row.id !== item.id)); } catch (cause) { setError(cause.message || "Could not delete this tour package."); } }} /> : <div className={`admin-record-layout ${isRequestSection ? "is-wide" : ""}`}>
          <section className="admin-panel admin-record-list"><div className="admin-record-list-head"><strong>{isRequestSection ? requestSectionTitle : section === "drivers" ? "Driver applicants" : "Vehicle attachment requests"}</strong><span>Newest first · {visibleCount} records</span></div>
            {sectionError ? <EmptyState title="Records unavailable" detail={sectionError} /> : isRequestSection ? <AdminRequestTable rows={sortedRequestRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)} count={visibleCount} page={page} pageSize={PAGE_SIZE} selectedId={selectedId} onSelect={setSelectedId} sort={requestSort} onSort={(field) => setRequestSort((current) => ({ field, direction: current.field === field && current.direction === "asc" ? "desc" : "asc" }))} attachmentMode={section === "attachments"} /> : (section === "drivers" ? filteredApplications : filteredAttachments).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((item) => section === "drivers" ? <button type="button" className={`admin-record-row ${selectedId === item.application_id ? "selected" : ""}`} key={item.application_id} onClick={() => setSelectedId(item.application_id)}><span className="admin-record-avatar driver">{item.full_name.slice(0, 1).toUpperCase()}</span><span className="admin-record-main"><strong>{item.full_name}</strong><small>{item.city_area} · {item.experience_years} years driving</small></span><span className={`admin-status status-${requestStatusClass(item.status)}`}>{item.status}</span><time>{prettyDate(item.created_at)}</time></button> : <button type="button" className={`admin-record-row ${selectedId === item.request_id ? "selected" : ""}`} key={item.request_id} onClick={() => setSelectedId(item.request_id)}><span className="admin-record-avatar request">{item.customer_name.slice(0, 1).toUpperCase()}</span><span className="admin-record-main"><strong>{item.customer_name}</strong><small>{requestTitle(item.request_type)} · {item.mobile}</small></span><span className={`admin-status status-${requestStatusClass(item.status)}`}>{item.status}</span><time>{prettyDate(item.created_at)}</time></button>)}
            {!isRequestSection && !sectionError && !loading && visibleCount === 0 && <EmptyState title="No records match" detail="Try changing the search or filters." />}
            <Pagination page={page} pageSize={PAGE_SIZE} count={visibleCount} onChange={setPage} />
          </section>
          {selectedDriver && <DriverDetail application={selectedDriver} onClose={() => setSelectedId("")} onSave={(patch) => updateRecord("driver_applications", "application_id", selectedDriver.application_id, patch, setApplications, applications)} />}
          {selectedRequest && <AdminRequestDetail key={selectedRequest.request_id} request={selectedRequest} onClose={() => setSelectedId("")} onSave={(patch) => updateRecord("customer_requests", "request_id", selectedRequest.request_id, patch, setRequests, requests)} onDelete={deleteCabBooking} />}
          {!selectedDriver && !selectedRequest && <aside className="admin-panel admin-detail-placeholder"><span>↖</span><strong>Select a record</strong><small>{section === "attachments" ? "Owner contact, vehicle, document and driver details appear here." : "Full customer, trip and quotation details appear here."}</small></aside>}
        </div>}
          {packageEditor && <PackageEditor value={packageEditor} busy={packageSaving} onCancel={() => setPackageEditor(null)} onSave={async (row) => { setPackageSaving(true); setError(""); try { const saved = packageEditor.__new ? await createTourPackage(row) : await updateTourPackage(packageEditor.id, row); setPackages((items) => packageEditor.__new ? [...items, saved].sort((a,b) => a.sort_order-b.sort_order) : items.map((item) => item.id === saved.id ? saved : item)); setPackageEditor(null); } catch (cause) { setError(cause.message || "Could not save the tour package."); } finally { setPackageSaving(false); } }} />}
        </>}
        <footer className="admin-footer"><span>CabConnect operations</span><span>Private administrator workspace · Data access protected by Supabase RLS</span></footer>
      </div>
    </AdminWorkspace>;
}

function EmptyState({ title, detail }) { return <div className="admin-empty"><span>◇</span><strong>{title}</strong><small>{detail}</small></div>; }

function newPackageDraft() {
  const data = { id: "", name: "", shortName: "", slug: "", state: "Tamil Nadu", summary: "", overview: "", hero: "", alt: "", duration: "", durationDays: "", category: [], highlights: [], attractions: [], itinerary: [], suitable: [], included: [], excluded: [], faqs: [], sourceLinks: [] };
  return { __new: true, id: "", slug: "", name: "", state: "Tamil Nadu", categories: [], hero_image: "", package_data: data, is_published: false, sort_order: 0 };
}

function PackagesTable({ packages, error, onToggle, onEdit, onCreate, onDelete }) {
  const [currentPage, setCurrentPage] = useState(1);
  const page = Math.min(currentPage, Math.max(1, Math.ceil(packages.length / PAGE_SIZE)));
  const shown = packages.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const unavailable = error ? getPackageUnavailableMessage(error) : null;
  return <section className="admin-panel admin-package-panel"><div className="admin-package-head"><div><span className="admin-eyebrow">WEBSITE CONTENT</span><h2>Tour catalogue</h2><p>Published packages appear on the public Tour Packages page.</p></div><div className="admin-package-actions"><span className="admin-count-chip">{packages.length} packages</span><button className="admin-primary admin-create-package" type="button" onClick={onCreate} disabled={Boolean(error)}>Add package <span>＋</span></button></div></div>{error ? <EmptyState title={unavailable.title} detail={unavailable.detail} /> : <><div className="admin-package-list">{shown.map((item) => <div className="admin-package-row" key={item.id}><span className="admin-package-icon">✦</span><span className="admin-package-copy"><strong>{item.name}</strong><small>{item.state} · {item.slug}</small></span><span className={`admin-published ${item.is_published ? "on" : "off"}`}><i />{item.is_published ? "Published" : "Draft"}</span><button type="button" className="admin-package-toggle" onClick={() => onToggle(item)}>{item.is_published ? "Unpublish" : "Publish"}</button><button type="button" className="admin-package-toggle" onClick={() => onEdit(item)}>Edit</button><button type="button" className="admin-package-toggle admin-delete-package" onClick={() => onDelete(item)}>Delete</button></div>)}{!packages.length && <EmptyState title="No tour packages found" detail="Add a package to start building the website catalogue." />}</div><Pagination page={page} pageSize={PAGE_SIZE} count={packages.length} onChange={setCurrentPage} /></>}</section>;
}

function PackageEditor({ value, busy, onCancel, onSave }) {
  const [fields, setFields] = useState(() => ({ ...value, packageDataText: JSON.stringify(value.package_data || {}, null, 2) }));
  const [validationError, setValidationError] = useState("");
  function update(key, next) { setFields((current) => ({ ...current, [key]: next })); }
  async function submit(event) {
    event.preventDefault(); setValidationError("");
    let packageData;
    try { packageData = JSON.parse(fields.packageDataText); } catch { setValidationError("Package content must be valid JSON."); return; }
    const id = fields.id.trim(); const name = fields.name.trim(); const state = fields.state.trim(); const slug = fields.slug.trim(); const image = fields.hero_image.trim();
    if (!id || !/^[a-z0-9-]+$/.test(id) || !name || !state || !/^\/tour-packages\/[^/]+$/.test(slug) || !image || !packageData || Array.isArray(packageData) || typeof packageData !== "object") { setValidationError("Enter a lowercase ID, name, state, a /tour-packages/ page path, image path and valid package JSON."); return; }
    const categories = Array.isArray(fields.categories) ? fields.categories : String(fields.categories || "").split(",").map((item) => item.trim()).filter(Boolean);
    packageData = { ...packageData, id, name, state, slug, hero: image, category: categories };
    await onSave({ id, slug, name, state, categories, hero_image: image, package_data: packageData, is_published: Boolean(fields.is_published), sort_order: Number(fields.sort_order) || 0 });
  }
  return <div className="admin-modal-backdrop" role="presentation"><section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="package-editor-title"><div className="admin-package-head"><div><span className="admin-eyebrow">WEBSITE CONTENT</span><h2 id="package-editor-title">{value.__new ? "Add tour package" : `Edit ${value.name}`}</h2><p>Updates are saved to the protected tour_packages table.</p></div><button type="button" className="admin-close-modal" onClick={onCancel} aria-label="Close">×</button></div><form className="admin-package-form" onSubmit={submit}><div className="admin-package-form-grid"><label className="admin-edit-field">Package ID<input required pattern="[a-z0-9-]+" value={fields.id} onChange={(e) => update("id", e.target.value)} disabled={!value.__new} placeholder="e.g. kanchipuram" /></label><label className="admin-edit-field">Package name<input required value={fields.name} onChange={(e) => update("name", e.target.value)} /></label><label className="admin-edit-field">State<input required value={fields.state} onChange={(e) => update("state", e.target.value)} /></label><label className="admin-edit-field">Page path<input required value={fields.slug} onChange={(e) => update("slug", e.target.value)} placeholder="/tour-packages/example" /></label><label className="admin-edit-field">Hero image path<input required value={fields.hero_image} onChange={(e) => update("hero_image", e.target.value)} /></label><label className="admin-edit-field">Categories<input value={Array.isArray(fields.categories) ? fields.categories.join(", ") : fields.categories} onChange={(e) => update("categories", e.target.value)} placeholder="Hill Station Getaways, Family Holidays" /></label><label className="admin-edit-field">Sort order<input type="number" value={fields.sort_order} onChange={(e) => update("sort_order", e.target.value)} /></label><label className="admin-edit-field admin-package-published-field"><span>Publish on website</span><input type="checkbox" checked={Boolean(fields.is_published)} onChange={(e) => update("is_published", e.target.checked)} /></label></div><label className="admin-edit-field">Full package content (JSON)<textarea rows="16" spellCheck="false" value={fields.packageDataText} onChange={(e) => update("packageDataText", e.target.value)} /></label>{validationError && <p className="admin-error" role="alert">{validationError}</p>}<div className="admin-modal-actions"><button type="button" className="admin-secondary" onClick={onCancel} disabled={busy}>Cancel</button><button type="submit" className="admin-primary" disabled={busy}>{busy ? "Saving…" : "Save package"}<span>↗</span></button></div></form></section></div>;
}

function Pagination({ page, pageSize, count, onChange }) {
  const pages = Math.max(1, Math.ceil(count / pageSize));
  useEffect(() => { if (page > pages) onChange(pages); }, [page, pages, onChange]);
  if (count <= pageSize) return null;
  return <div className="admin-pagination"><span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, count)} of {count}</span><div><button type="button" onClick={() => onChange(Math.max(1, page - 1))} disabled={page <= 1}>Previous</button><span>Page {page} of {pages}</span><button type="button" onClick={() => onChange(Math.min(pages, page + 1))} disabled={page >= pages}>Next</button></div></div>;
}

function ReportsPanel({ requests, applications, packages, errors, from, to, setFrom, setTo }) {
  const filtered = requests.filter((item) => {
    const date = new Date(item.created_at);
    return (!from || date >= new Date(`${from}T00:00:00`)) && (!to || date <= new Date(`${to}T23:59:59.999`));
  });
  const groupCounts = (items, getKey) => Object.entries(items.reduce((acc, item) => { const key = getKey(item) || "Not specified"; acc[key] = (acc[key] || 0) + 1; return acc; }, {})).sort((a, b) => b[1] - a[1]);
  const vehicleCategory = (item) => {
    const data = item.request_data || {};
    const categories = [data.vehicleCategory, data.vehicleType, data.vehicleLabel, data.vehicle, data.vehicleId, ...(Array.isArray(data.vehicles) ? data.vehicles.map((vehicle) => vehicle.category || vehicle.type || vehicle.model) : [])].filter(Boolean);
    return [...new Set(categories.map(String))].join(", ") || "Not specified";
  };
  const byDay = groupCounts(filtered, (item) => new Date(item.created_at).toLocaleDateString("en-CA")).sort((a, b) => a[0].localeCompare(b[0]));
  const byType = groupCounts(filtered, (item) => {
    const data = item.request_data || {};
    const service = data.serviceName || data.service;
    return service ? `${requestTitle(item.request_type)} · ${service}` : requestTitle(item.request_type);
  });
  const byStatus = groupCounts(filtered, (item) => item.status);
  const byVehicle = groupCounts(filtered, vehicleCategory);
  return <section className="admin-reports"><div className="admin-report-filter"><div><span className="admin-eyebrow">ACTUAL SUBMISSIONS</span><h2>Reports</h2><p>Summaries use records loaded from Supabase. Dates apply to customer requests.</p></div><label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div><div className="admin-report-kpis"><article><span>Customer requests in range</span><strong>{errors.requests ? "—" : filtered.length}</strong></article><article><span>All driver applications</span><strong>{errors.drivers ? "—" : applications.length}</strong></article><article><span>Published packages</span><strong>{errors.packages ? "—" : packages.filter((item) => item.is_published).length}</strong></article></div><div className="admin-report-grid"><ReportTable title="Requests by date" rows={byDay} error={errors.requests} /><ReportTable title="Requests by type" rows={byType} error={errors.requests} /><ReportTable title="Requests by status" rows={byStatus} error={errors.requests} /><ReportTable title="Vehicle category" rows={byVehicle} error={errors.requests} /></div></section>;
}

function ReportTable({ title, rows, error }) {
  return <section className="admin-panel admin-report-card"><h3>{title}</h3>{error ? <EmptyState title="Report unavailable" detail={error} /> : rows.length ? <div className="admin-report-rows">{rows.map(([label, count]) => <div key={label}><span>{label}</span><strong>{count}</strong></div>)}</div> : <EmptyState title="No matching submissions" detail="Change the date range or refresh the dashboard." />}</section>;
}

function DriverDetail({ application, onClose, onSave }) {
  return <aside className="admin-panel admin-detail"><div className="admin-detail-head"><span className="admin-record-avatar driver large">{application.full_name.slice(0, 1).toUpperCase()}</span><div><span className="admin-eyebrow">DRIVER APPLICATION</span><h2>{application.full_name}</h2></div><button type="button" aria-label="Close details" onClick={onClose}>×</button></div><p className="admin-detail-date">Received {prettyDate(application.created_at)}</p>
    <dl className="admin-detail-data">{[["Application reference", application.application_id], ["Contact consent", application.contact_consent ? "Granted" : "Not recorded"], ["Mobile", application.mobile], ["WhatsApp", application.whatsapp], ["Location", application.city_area], ["Experience", `${application.experience_years} years`], ["Driving licence", application.licence_status], ["Driver badge", application.badge_status], ["Police verification", application.police_verification_certificate], ["Work type", application.preferred_work_type], ["Availability", application.preferred_shift], ["Languages", application.languages || "Not provided"], ["Previous experience", application.previous_experience || "Not provided"], ["Expected salary", application.expected_monthly_salary ? `₹${application.expected_monthly_salary.toLocaleString("en-IN")} / month` : "Not provided"], ["Additional info", application.additional_information || "Not provided"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <label className="admin-edit-field">Application status<select value={application.status} onChange={(event) => onSave({ status: event.target.value })}>{APPLICATION_STATUSES.map((item) => <option key={item}>{item}</option>)}</select></label>
    <label className="admin-edit-field">Internal notes<textarea rows="4" maxLength="5000" defaultValue={application.admin_notes} key={`${application.application_id}-${application.updated_at}`} onBlur={(event) => { if (event.target.value !== application.admin_notes) onSave({ admin_notes: event.target.value }); }} /></label>
    <div className="admin-contact-actions"><a href={`tel:${application.mobile}`}>Call applicant</a><a href={`https://wa.me/91${application.whatsapp}`} target="_blank" rel="noreferrer">WhatsApp ↗</a></div>
  </aside>;
}
