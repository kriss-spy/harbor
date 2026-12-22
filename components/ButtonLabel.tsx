// Both labels participate in layout. Only the current action is exposed to assistive technology.
export function ButtonLabel({
  label,
  alternate,
  showAlternate,
}: {
  label: string;
  alternate: string;
  showAlternate: boolean;
}) {
  return (
    <span className="button-label">
      <span aria-hidden={showAlternate}>{label}</span>
      <span aria-hidden={!showAlternate}>{alternate}</span>
    </span>
  );
}
