import { useEffect, useRef, useState } from 'react'
import { Icon } from './Sea'

/** A question for the confirm dialog; run does the work once the owner says yes. */
export type Ask = { title: string; body: string; yes: string; run: () => Promise<void> }

export const fail = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** Confirm step for anything that cannot be undone; stays open with the error if the work fails. */
export function Confirm({ ask, onClose }: { ask: Ask; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  const yes = async () => {
    setBusy(true)
    setError(null)
    try { await ask.run(); ref.current?.close() } catch (err) { setError(fail(err)) } finally { setBusy(false) }
  }
  return (
    <dialog ref={ref} className="confirm" onClose={onClose} aria-labelledby="confirm-title">
      <div className="confirm-ico"><Icon name="trash" /></div>
      <h2 id="confirm-title">{ask.title}</h2>
      <p className="sub">{ask.body}</p>
      {error && <p role="alert" className="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="secondary" autoFocus onClick={() => ref.current?.close()}>{error ? 'ปิด' : 'ยกเลิก'}</button>
        {!error && <button type="button" className="solid-danger" disabled={busy} onClick={yes}>{busy ? 'กำลังลบ...' : ask.yes}</button>}
      </div>
    </dialog>
  )
}
