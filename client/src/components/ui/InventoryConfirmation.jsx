import * as Dialog from '@radix-ui/react-dialog';
import { useRef } from 'react';
import { quantity } from '../../lib/inventoryFormat';

export default function InventoryConfirmation({ title, description, items, direction, busy, cancelLabel = 'Cancel', confirmLabel, onClose, onConfirm }) {
  const cancel = useRef(null);
  const opener = useRef(null);
  return <Dialog.Root open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
      <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[85vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto glass-card p-6 text-white"
        onOpenAutoFocus={event => {
          event.preventDefault();
          opener.current = document.activeElement;
          cancel.current?.focus();
        }}
        onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus(); }}>
        <Dialog.Title className="text-xl font-bold">{title}</Dialog.Title>
        <Dialog.Description className="my-3">{description}</Dialog.Description>
        {items && <ul className="space-y-1">{items.map(item => <li key={item.id}>
          {item.product?.sku} · {item.product?.name} · {quantity(direction * item.quantity, item.product?.unit_of_measure, true)}
        </li>)}</ul>}
        <div className="mt-5 flex gap-4">
          <button ref={cancel} disabled={busy} onClick={onClose} className="glass-button px-4 py-2">{cancelLabel}</button>
          <button disabled={busy} onClick={onConfirm} className="glass-button px-4 py-2">{confirmLabel}</button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
