import { useLayoutEffect, useRef } from 'react'

export default function Sheet({ title, children, onDismiss, initialFocusRef, error }) {
  const dialogRef = useRef(null)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    initialFocusRef?.current?.setAttribute('autofocus', '')
    dialog.showModal()
    return () => dialog.close()
  }, [initialFocusRef])

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby="sheet-title"
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onDismiss()
      }}
    >
      <div className="sheet-body">
        <span className="sheet-handle" aria-hidden="true" />
        <div className="sheet-header">
          <h2 id="sheet-title">{title}</h2>
          <button type="button" className="icon-button close-button" aria-label="关闭" onClick={onDismiss}>×</button>
        </div>
        {error && <p className="storage-error field-error" role="alert">{error}</p>}
        {children}
      </div>
    </dialog>
  )
}
