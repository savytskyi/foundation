import type { AttributionRecord } from '../../api/types';
import { ReadOnlyField } from '../../components/Field';
import { SectionCard } from '../../components/SectionCard';
import { buildAttributionItems } from './attribution';

export function AttributionSection({ attribution }: { attribution: AttributionRecord | null }) {
  const items = buildAttributionItems(attribution);

  return (
    <SectionCard title="Attribution" description="Marketing and acquisition data captured on this user profile.">
      {attribution ? (
        <>
          <div className="form-grid">
            {items.length > 0 ? (
              items.map((item) => (
                <ReadOnlyField key={item.label} label={item.label}>
                  {item.value}
                </ReadOnlyField>
              ))
            ) : (
              <div className="helper-text">Attribution data exists but does not include the common campaign fields.</div>
            )}
          </div>
          <div className="field field--full attribution-json-wrap">
            <span>Raw Attribution JSON</span>
            <pre className="code-block">{JSON.stringify(attribution, null, 2)}</pre>
          </div>
        </>
      ) : (
        <div className="helper-text">No attribution data recorded for this user.</div>
      )}
    </SectionCard>
  );
}
