import React from "react";
import { policyDate, termsVersion } from "../shared/policies";
import { ArrowLeft, TriangleAlert } from "lucide-react";

export default function Terms() {
  React.useEffect(() => {
    const previous = document.title;
    document.title = "Terms & Conditions · SketchSpark";
    return () => { document.title = previous; };
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-5 pb-20 pt-6 sm:px-10">
      <a href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--brand)] hover:underline">
        <ArrowLeft size={16} aria-hidden /> Back to SketchSpark
      </a>
      <header className="my-9">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Terms &amp; Conditions</h1>
        <p className="mt-3 text-sm text-[var(--muted-ink)]">Last updated {policyDate(termsVersion)}</p>
        <p className="mt-6 leading-7">These terms cover creating, saving and sharing diagrams with
          SketchSpark. When you create an account, you agree to these terms and our Privacy Policy.</p>
      </header>
      <article className="space-y-8 leading-7 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold [&_p+p]:mt-3">
        <section>
          <h2>Your account</h2>
          <p>Use an email address you control and keep your sign-in details private.
            If you suspect someone else has accessed your account, reset your password
            and review who has access to your shared boards.</p>
        </section>
        <section>
          <h2>Your diagrams and shared work</h2>
          <p>You keep your rights to the content you create. You give SketchSpark permission
            to store, copy, process and display your content as needed to provide the features
            you use, including syncing, sharing and AI assistance.</p>
          <p>Only upload or share material you have permission to use. People you invite
            may be able to view, copy or edit a board. Check the contents and access settings
            before sharing a link.</p>
        </section>
        <section className="rounded-xl border border-[var(--line)] bg-[var(--paper-2)] p-5">
          <h2 className="flex items-center gap-2"><TriangleAlert size={20} aria-hidden /> AI diagrams and edits</h2>
          <p>AI features are optional. An external AI provider processes prompts and any
            diagram details or labels included in a request. Keep passwords, personal information
            and confidential work out of these requests.</p>
          <p>AI can omit steps, mislabel connections or suggest incorrect information.
            Review the result before applying changes, sharing it or relying on it.</p>
        </section>
        <section>
          <h2>Acceptable use</h2>
          <p>Use SketchSpark lawfully and respect other people’s privacy and intellectual property.
            Do not access accounts or boards without permission, distribute harmful files,
            bypass usage limits or disrupt the service. We may restrict access to stop abuse
            or protect other users.</p>
        </section>
        <section>
          <h2>Availability and backups</h2>
          <p>Service interruptions can delay syncing or make boards temporarily unavailable.
            Clearing browser data can erase local work. Export important boards as JSON
            so you can reopen an editable copy if you lose access.</p>
        </section>
      </article>
    </main>
  );
}
