/** Links shown alongside group onboarding and in the home-page footer. */
export default function LegalLinks() {
  return (
    <p className="legal-links">
      <a href="https://github.com/pamagister/travelhub/blob/main/docs/legal/datenschutz.md" target="_blank" rel="noreferrer">Datenschutz</a>
      <span aria-hidden="true"> · </span>
      <a href="https://github.com/pamagister/travelhub/blob/main/docs/legal/nutzung.md" target="_blank" rel="noreferrer">Nutzungsbedingungen</a>
      <span aria-hidden="true"> · </span>
      <a href="https://github.com/pamagister/travelhub/blob/main/docs/legal/impressum.md" target="_blank" rel="noreferrer">Impressum</a>
      <span aria-hidden="true"> · </span>
      <a href="https://github.com/pamagister/travelhub" target="_blank" rel="noreferrer">GitHub</a>
    </p>
  );
}
