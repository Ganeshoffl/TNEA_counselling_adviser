export default function DataTransparency({ meta }) {
  if (!meta) return null

  // Known official source URLs for the datasets bundled with the app. Sources
  // that do not have a direct, stable URL are shown as plain text.
  const SOURCE_URLS = {
    'vacancy position':
      'https://static.tneaonline.org/docs/TNEA-2026-GENERAL-ACADEMIC-VACANCY-POSITION-AFTER-ROUND-1.pdf',
    'allotment list':
      'https://static.tneaonline.org/docs/TNEA-2026-ROUND-1-GENERAL-ACADEMIC-PROVISIONAL-ALLOTMENT-LIST.pdf',
    'NIRF Rankings':
      'https://www.nirfindia.org/Rankings/2025/EngineeringRanking.html',
    'per-institute data disclosures':
      'https://www.nirfindia.org/Rankings/2025/EngineeringRanking.html',
  }

  const sourceUrl = (source) => {
    const key = Object.keys(SOURCE_URLS).find((k) =>
      source.toLowerCase().includes(k.toLowerCase())
    )
    return key ? SOURCE_URLS[key] : null
  }

  return (
    <div className="card">
      <h2>Where the data comes from</h2>
      <dl className="kv">
        <dt>Admission year</dt>
        <dd>{meta.admission_year}</dd>
        <dt>Colleges in the official TNEA list</dt>
        <dd>{meta.college_count}</dd>
        <dt>With verifiable quality data</dt>
        <dd>{meta.recommendable_count}</dd>
        <dt>Rounds published by TNEA</dt>
        <dd>{meta.rounds_with_official_data.join(', ')}</dd>
      </dl>

      <h3>Data confidence</h3>
      <ul className="legend" style={{ paddingLeft: 18, margin: 0 }}>
        {Object.entries(meta.data_confidence_legend).map(([grade, text]) => (
          <li key={grade}>
            <span className="g">{grade}</span>
            {text}
            {meta.data_confidence_counts?.[grade] != null && (
              <> <em style={{ color: 'var(--dim)' }}>({meta.data_confidence_counts[grade]} colleges)</em></>
            )}
          </li>
        ))}
      </ul>

      <h3>Quality weights</h3>
      <table className="components">
        <tbody>
          {Object.entries(meta.scoring_weights).map(([key, weight]) => (
            <tr key={key}>
              <td>{key.replace(/_/g, ' ')}</td>
              <td className="num">{Math.round(weight * 100)}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p style={{ fontSize: '0.78rem', color: 'var(--dim)', marginTop: 8 }}>
        Placement carries 50% in total. Weights are a modelling choice, published so they
        can be argued with. The figures they are applied to are official.
      </p>

      <h3>Sources</h3>
      <ul className="legend" style={{ paddingLeft: 18, margin: 0 }}>
        {meta.sources.map((source) => {
          const url = sourceUrl(source)
          return (
            <li key={source} style={{ marginBottom: 6 }}>
              {url ? (
                <a href={url} target="_blank" rel="noreferrer">{source}</a>
              ) : (
                source
              )}
            </li>
          )
        })}
      </ul>

      <h3>Policy source</h3>
      <ul className="legend" style={{ paddingLeft: 18, margin: 0 }}>
        <li style={{ marginBottom: 8 }}>
          <a
            href="https://static.tneaonline.org/docs/8_TNEA_2024_Counselling_procedure_2026.pdf"
            target="_blank"
            rel="noreferrer"
          >
            TNEA counselling procedure (DoTE, Tamil Nadu) — 2026 admission cycle
          </a>
          <p style={{ fontSize: '0.76rem', color: 'var(--dim)', marginTop: 3 }}>
            Official counselling-procedure document in force for the 2026
            admission cycle. Its body states “TNEA 2026 - Online Counselling
            Procedure”; the source filename retains “2024” as the base
            procedure revision, which does not reflect the content year. The
            six confirmation-option clauses were read directly from this PDF
            (it is machine-readable) and the 2026 Information Brochure below
            corroborates them.
          </p>
        </li>
        <li style={{ marginBottom: 8 }}>
          <a
            href="https://static.tneaonline.org/docs/2_Information_Brochure_2026.pdf"
            target="_blank"
            rel="noreferrer"
          >
            TNEA Information Brochure — 2026
          </a>
          <p style={{ fontSize: '0.76rem', color: 'var(--dim)', marginTop: 3 }}>
            Corroborates the six official seat-confirmation options. Counselling is
            conducted online in rounds (procedure item 7); the procedure describes
            three rounds and does not promise a Round 4.
          </p>
        </li>
      </ul>
    </div>
  )
}
