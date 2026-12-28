import React from "react";

export function WorkspaceLoading(): React.ReactElement {
  return <main className="workspace-loading" aria-busy="true">
    <div className="workspace-loading-card" role="status">
      <p>Opening workspace…</p>
      <div className="workspace-skeleton" aria-hidden="true" />
      <div className="workspace-skeleton short" aria-hidden="true" />
    </div>
  </main>;
}
