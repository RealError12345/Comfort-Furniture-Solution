import React from 'react';
import { BrandMark } from './BrandMark';

const Bone: React.FC<{ className: string }> = ({ className }) => <div className={`cf-bone ${className}`} />;

const Cards: React.FC<{ count: number }> = ({ count }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
    {Array.from({ length: count }, (_, i) => (
      <div key={i} className="saas-card p-4 space-y-3">
        <Bone className="h-3 w-2/3" />
        <Bone className="h-6 w-1/2" />
        <Bone className="h-2.5 w-4/5" />
      </div>
    ))}
  </div>
);

const Rows: React.FC<{ count: number }> = ({ count }) => (
  <div className="saas-card p-4 space-y-4">
    <Bone className="h-4 w-40" />
    {Array.from({ length: count }, (_, i) => (
      <div key={i} className="flex items-center gap-3">
        <Bone className="h-9 w-9 shrink-0" />
        <div className="flex-1 space-y-2">
          <Bone className="h-3 w-1/2" />
          <Bone className="h-2.5 w-1/3" />
        </div>
        <Bone className="h-3 w-16" />
      </div>
    ))}
  </div>
);

/** Shaped like the dashboard the signed-in person is about to see. */
export const WorkspaceSkeleton: React.FC<{ role: string }> = ({ role }) => {
  const factory = role === 'factory_manager';
  const admin = role === 'admin';
  return (
    <div role="status" aria-busy="true" className="min-h-screen bg-background flex">
      <span className="sr-only">Loading your dashboard</span>
      <aside className="hidden lg:flex w-64 shrink-0 flex-col gap-3 border-r border-outline-variant bg-sidebar p-4">
        <div className="flex items-center gap-3 mb-3">
          <BrandMark size="md" />
          <Bone className="h-3 w-32" />
        </div>
        {Array.from({ length: factory ? 2 : admin ? 14 : 10 }, (_, i) => (
          <Bone key={i} className="h-8 w-full" />
        ))}
      </aside>
      <main className="flex-1 min-w-0 p-4 lg:p-8 space-y-4 lg:space-y-6">
        <div className="flex items-center gap-3">
          <span className="lg:hidden">
            <BrandMark size="md" />
          </span>
          <div className="space-y-2">
            <Bone className="h-5 w-44" />
            <Bone className="h-3 w-60 max-w-full" />
          </div>
        </div>
        {factory ? (
          <>
            <Cards count={4} />
            <Rows count={5} />
          </>
        ) : (
          <>
            <div className="saas-card p-5 space-y-3">
              <Bone className="h-6 w-56 max-w-full" />
              <Bone className="h-3 w-72 max-w-full" />
              <Bone className="h-9 w-40" />
            </div>
            <Cards count={admin ? 8 : 4} />
            <Rows count={4} />
          </>
        )}
      </main>
    </div>
  );
};
