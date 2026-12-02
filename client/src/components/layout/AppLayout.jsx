import { useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import Sidebar from './Sidebar';

export default function AppLayout() {
  const drawer = useRef(null);
  const location = useLocation();
  return (
    <div className="workspace-shell flex h-dvh text-text-primary overflow-hidden relative">
      <aside className="hidden md:block"><Sidebar /></aside>
      <dialog ref={drawer} aria-label="Navigation" className="m-0 h-dvh max-h-none bg-bg-base text-white backdrop:bg-black/60"
        onClick={e => { if (e.target === drawer.current || e.target.closest('a')) drawer.current.close(); }}>
        <button aria-label="Close navigation" className="absolute right-2 top-2 z-[60] min-h-11 min-w-11 grid place-items-center" onClick={() => drawer.current.close()}><X /></button>
        <Sidebar />
      </dialog>
      <div className="workspace-board flex-1 relative flex flex-col min-w-0 overflow-hidden">
        <button onClick={() => drawer.current.showModal()} aria-label="Open navigation" className="md:hidden self-start m-2 min-h-11 min-w-11 grid place-items-center rounded-lg border border-white/15"><Menu /></button>
        <main key={location.pathname} className="flex-1 min-h-0 flex flex-col overflow-auto"><Outlet /></main>
      </div>
    </div>
  );
}
