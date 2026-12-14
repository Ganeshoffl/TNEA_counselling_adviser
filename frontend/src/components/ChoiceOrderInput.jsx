import { useMemo, useState } from 'react'

/**
 * Ordered college-branch preference input (choice order).
 *
 * The student builds an ordered list of college + branch preferences. The exact
 * order is preserved and sent to the engine as `choice_order`. Upward movement
 * can only consider preferences ranked ABOVE the current allotment, so the
 * component highlights where the current allotment sits in the list (if it is
 * included) and validates that an allotted candidate's current seat appears in
 * the list whenever a choice order is submitted.
 *
 * Emits the ordered array via onChange(preferences). Each preference is
 * { college_code, branch_code, college_name, branch_name }.
 */

const DANGER_COLOR = '#f87171'

export default function ChoiceOrderInput({
  colleges,
  branches,
  currentCollegeCode = null,
  currentBranchCode = null,
  onChange,
  error,
}) {
  const [preferences, setPreferences] = useState([])
  const [collegeQuery, setCollegeQuery] = useState('')
  const [newCollegeCode, setNewCollegeCode] = useState('')
  const [newBranchCode, setNewBranchCode] = useState('')

  const collegeByCode = useMemo(
    () => new Map(colleges.map((c) => [c.college_code, c])),
    [colleges]
  )

  const collegeMatches = useMemo(() => {
    const q = collegeQuery.trim().toLowerCase()
    if (!q) return []
    return colleges
      .filter((c) => c.official_name.toLowerCase().includes(q))
      .slice(0, 10)
  }, [collegeQuery, colleges])

  const branchOptions = useMemo(() => {
    const college = collegeByCode.get(Number(newCollegeCode)) || null
    if (!college?.branches?.length) return []
    return college.branches.map((code) => [code, branches[code] || code])
  }, [newCollegeCode, branches, collegeByCode])

  const selectedCollege = collegeByCode.get(Number(newCollegeCode)) || null
  const selectedBranch = branches[newBranchCode] || newBranchCode

  const prefKey = (p) => `${p.college_code}|${p.branch_code}`

  const hasDuplicate = (collegeCode, branchCode) =>
    preferences.some((p) => p.college_code === collegeCode && p.branch_code === branchCode)

  const allotmentInList = preferences.some(
    (p) =>
      p.college_code === Number(currentCollegeCode) &&
      p.branch_code === String(currentBranchCode).toUpperCase()
  )

  const currentAllotmentLabel = useMemo(() => {
    if (!currentCollegeCode || !currentBranchCode) return null
    const college = collegeByCode.get(Number(currentCollegeCode))
    const branch = String(currentBranchCode).toUpperCase()
    if (!college) return null
    return `${college.display_name} — ${branch}`
  }, [currentCollegeCode, currentBranchCode, collegeByCode])

  const validationError = useMemo(() => {
    if (preferences.length === 0) return null
    // Current allotment must appear in the list when a choice order is
    // submitted for an allotted candidate.
    if (currentCollegeCode && currentBranchCode && !allotmentInList) {
      return 'Your current allotment must be included in your choice order.'
    }
    return null
  }, [preferences, currentCollegeCode, currentBranchCode, allotmentInList])

  const addPreference = () => {
    const code = Number(newCollegeCode)
    const branch = String(newBranchCode).toUpperCase()
    if (!collegeByCode.has(code)) return
    if (!selectedCollege || !selectedCollege.branches.includes(branch)) return
    if (hasDuplicate(code, branch)) return
    const next = [
      ...preferences,
      {
        college_code: code,
        branch_code: branch,
        college_name: selectedCollege.display_name,
        branch_name: branches[branch] || branch,
      },
    ]
    setPreferences(next)
    onChange?.(next)
    setNewCollegeCode('')
    setNewBranchCode('')
    setCollegeQuery('')
  }

  const removePreference = (index) => {
    const next = preferences.filter((_, i) => i !== index)
    setPreferences(next)
    onChange?.(next)
  }

  const movePreference = (index, delta) => {
    const target = index + delta
    if (target < 0 || target >= preferences.length) return
    const next = [...preferences]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    setPreferences(next)
    onChange?.(next)
  }

  const clearAll = () => {
    setPreferences([])
    onChange?.([])
  }

  const submitError = error || validationError

  return (
    <div className="card choice-order-card">
      <h3>Your choice order (optional)</h3>
      <p className="field">
        <label htmlFor="choice-order-hint">Order the colleges you would accept</label>
        <span className="hint">
          List colleges in your true preference order. Upward movement can only
          target preferences ranked{' '}
          <strong>above</strong> your current allotment. If you hold an
          allotment, it must appear in the list when you submit a choice order.
        </span>
      </p>

      {currentAllotmentLabel && (
        <div className="callout" style={{ marginBottom: 12 }}>
          <strong>Your current allotment:</strong> {currentAllotmentLabel}
          {!allotmentInList && preferences.length > 0 && (
            <div style={{ marginTop: 6, color: DANGER_COLOR }}>
              ⚠ Include your current allotment in the choice order so upward
              movement can be judged against it.
            </div>
          )}
        </div>
      )}

      {/* Add new preference */}
      <div className="row-2" style={{ marginBottom: 10 }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="choice-college">College</label>
          <input
            id="choice-college"
            type="text"
            placeholder="Search college name…"
            value={collegeQuery}
            onChange={(e) => setCollegeQuery(e.target.value)}
          />
          {collegeMatches.length > 0 && (
            <div style={{ marginTop: 4 }}>
              {collegeMatches.map((c) => (
                <button
                  key={c.college_code}
                  type="button"
                  className="link"
                  onClick={() => {
                    setNewCollegeCode(String(c.college_code))
                    setNewBranchCode('')
                    setCollegeQuery(c.display_name)
                  }}
                >
                  [{c.college_code}] {c.display_name}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <label htmlFor="choice-branch">Branch</label>
          <select
            id="choice-branch"
            value={newBranchCode}
            onChange={(e) => setNewBranchCode(e.target.value)}
            disabled={!branchOptions.length}
          >
            <option value="">Select branch</option>
            {branchOptions.map(([code, name]) => (
              <option key={code} value={code}>
                {code} — {name}
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', alignItems: 'end', gap: 8, marginTop: 26 }}>
          <button
            type="button"
            className="primary"
            onClick={addPreference}
            disabled={
              !selectedCollege ||
              !newBranchCode ||
              hasDuplicate(Number(newCollegeCode), String(newBranchCode).toUpperCase())
            }
          >
            Add to list
          </button>
        </div>
      </div>

      {/* Ordered list */}
      <div className="choice-order-list">
        {preferences.length === 0 && (
          <div className="empty">No preferences added yet.</div>
        )}
        {preferences.map((p, i) => (
          <div
            key={prefKey(p)}
            className="choice-order-item"
            style={{
              marginBottom: 8,
              display: 'flex',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <span
              className="choice-order-rank"
              style={{
                width: 22,
                textAlign: 'center',
                fontSize: '0.85rem',
                color: '#9badc6',
                fontWeight: 600,
              }}
            >
              {i + 1}
            </span>
            <span className="choice-order-text" style={{ flex: 1 }}>
              [{p.college_code}] {p.college_name}
              <br />
              <span style={{ fontSize: '0.8rem', color: '#9badc6' }}>
                {p.branch_code} — {p.branch_name}
              </span>
            </span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              {i > 0 && (
                <button
                  type="button"
                  className="link"
                  onClick={() => movePreference(i, -1)}
                  title="Move up"
                >
                  ↑
                </button>
              )}
              {i < preferences.length - 1 && (
                <button
                  type="button"
                  className="link"
                  onClick={() => movePreference(i, 1)}
                  title="Move down"
                >
                  ↓
                </button>
              )}
              <button
                type="button"
                className="link"
                onClick={() => removePreference(i)}
                style={{ color: DANGER_COLOR }}
                title="Remove"
              >
                ✕
              </button>
            </div>
            {p.college_code === Number(currentCollegeCode) &&
            String(p.branch_code).toUpperCase() === String(currentBranchCode).toUpperCase() && (
              <span
                style={{
                  fontSize: '0.72rem',
                  color: '#60a5fa',
                  marginLeft: 8,
                  fontWeight: 600,
                }}
              >
                (current allotment)
              </span>
            )}
          </div>
        ))}
      </div>

      {submitError && (
        <div className="callout error" style={{ marginTop: 10 }}>
          {submitError}
        </div>
      )}

      <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="link"
          onClick={clearAll}
          disabled={preferences.length === 0}
        >
          Clear all
        </button>
      </div>

      <input
        type="hidden"
        name="choice_order"
        value={JSON.stringify(preferences)}
      />
    </div>
  )
}
