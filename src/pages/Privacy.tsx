import React from "react";
import { policyDate, privacyVersion } from "../shared/policies";
import { ArrowLeft, ShieldCheck, TriangleAlert } from "lucide-react";

export default function Privacy() {
  React.useEffect(() => {
    const previous = document.title;
    document.title = "Privacy Policy · SketchSpark";
    if (location.hash === "#ai") document.getElementById("ai")?.scrollIntoView();
    return () => { document.title = previous; };
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-5 pb-20 pt-6 sm:px-10">
      <a href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--brand)] hover:underline">
        <ArrowLeft size={16} aria-hidden /> Back to SketchSpark
      </a>
      <header className="my-9">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Privacy Policy</h1>
        <p className="mt-3 text-sm text-[var(--muted-ink)]">Last updated {policyDate(privacyVersion)}</p>
        <p className="mt-6 flex items-center gap-3 rounded-xl bg-[var(--brand-tint)] p-4 font-semibold">
          <ShieldCheck className="shrink-0 text-[var(--brand)]" aria-hidden />
          We do not sell any of your data to anyone.
        </p>
      </header>
      <article className="space-y-8 leading-7 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_p+p]:mt-3">
        <section>
          <h2>Your account</h2>
          <p>When you sign up, we save your name and email address. We also record which
            versions of the Terms &amp; Conditions and Privacy Policy you accepted and the date
            and time of your agreement. Our sign-in service
            handles your password, verifies your email and helps you recover access.
            We use your account ID to connect you to your saved boards and shared rooms.</p>
        </section>
        <section>
          <h2>Where your work is saved</h2>
          <p>SketchSpark uses browser storage for local boards, saved versions, preferences and sign-in sessions.
            Guest boards stay in this browser unless you choose to transfer or share them.
            Export any local work you want to keep before clearing site data.</p>
          <p>When you sync boards, we store their names, contents and settings in the cloud
            so you can open them on other devices. People with access to a shared board can
            see its contents and your changes. Share room links only with people you trust.</p>
        </section>
        <section id="ai" className="scroll-mt-6 rounded-xl border border-[var(--line)] bg-[var(--paper-2)] p-5">
          <h2 className="flex items-center gap-2"><TriangleAlert size={20} aria-hidden /> Using AI carefully</h2>
          <p>When you ask AI to generate a diagram, we send your prompt to an external AI
            provider through its API. Edits and refinements also include the selected diagram
            or current preview, including labels and connections. Simplifying labels can send
            unfamiliar text from the preview, selection or, if nothing is selected, the board.</p>
          <p><strong>Remove sensitive details before sending.</strong> Replace real names, customer
            records, passwords, API keys and confidential project details with placeholders.
            AI can make mistakes, so check the diagram before using or sharing it.</p>
          <p>You can draw and edit manually without sending an AI request.</p>
        </section>
        <section>
          <h2>Services and usage information</h2>
          <p>We use service providers to host SketchSpark, manage accounts, store synced work
            and process AI requests. They receive information needed for those tasks.
            We use technical information such as IP addresses, account IDs and request counts
            to enforce usage limits and prevent abuse.</p>
        </section>
        <section>
          <h2>Managing your boards</h2>
          <p>Boards in Trash remain saved so you can restore them. To remove a board and
            its saved versions, open Trash and choose Delete, then confirm permanent deletion.
            Clearing your browser data only removes local copies. It does not erase cloud data.</p>
        </section>
      </article>
    </main>
  );
}
