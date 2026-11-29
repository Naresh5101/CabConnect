export default function RequestConfirmation({
  name,
  noun = "request",
  description = "Our authorised team will review the details and follow up with you.",
  reference,
  referenceLabel = "Request reference",
  whatsappUrl,
  whatsappLabel = "Review request in WhatsApp",
  disclaimer = "This is a request, not a confirmed booking. Our team will contact you to confirm.",
  onStartAnother,
  showHeading = true,
}) {
  const displayReference = String(reference || "").slice(0, 8).toUpperCase();

  return <>
    {showHeading && <div className="booking-card-head booking-card-head-success">
      <div><span className="card-step">CABCONNECT · REQUEST RECEIVED</span><h3>Thanks, your request is in.</h3></div>
      <span className="booking-step-counter booking-success-counter" aria-hidden="true">✓</span>
    </div>}
    <section className="booking-success-view" role="status" aria-live="polite">
      <div className="booking-success-icon" aria-hidden="true">✓</div>
      <p className="booking-success-eyebrow">REQUEST SAVED</p>
      <h4>We’ve received your {noun}{name ? `, ${name}` : ""}.</h4>
      <p className="booking-success-copy">{description}</p>
      <div className="booking-success-reference"><span>{referenceLabel}</span><strong>{displayReference}</strong><small>Keep this number when contacting CabConnect.</small></div>
      {whatsappUrl
        ? <a className="booking-success-whatsapp" href={whatsappUrl} target="_blank" rel="noreferrer">{whatsappLabel} <span aria-hidden="true">↗</span></a>
        : <p className="booking-success-copy">WhatsApp is unavailable right now. Your request has still been received.</p>}
      <p className="booking-success-disclaimer">{disclaimer}</p>
      {onStartAnother && <button className="booking-success-new" type="button" onClick={onStartAnother}>Start another request</button>}
    </section>
  </>;
}
