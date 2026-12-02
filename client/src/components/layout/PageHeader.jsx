import React from 'react';

export default function PageHeader({ title, subtitle, action }) {
  return (
    <div className="board-header flex flex-wrap gap-3 items-center justify-between px-4 sm:px-8 py-6 border-b border-white/10">
      <div>
        <h1 className="font-heading text-3xl sm:text-4xl font-semibold tracking-tight text-white">{title}</h1>
        {subtitle && (
          <p className="text-sm text-text-secondary mt-1">{subtitle}</p>
        )}
      </div>
      {action && (
        <div>
          {action}
        </div>
      )}
    </div>
  );
}
