import type { Metadata } from "next";
import { breadcrumbJsonLd, pageMetadata } from "@/lib/pageMetadata";
import Link from "next/link";
import { CONTACT_EMAIL, formatPageDate, PAGE_UPDATED } from "@/lib/site";
import { JsonLd } from "@/components/JsonLd";

export const metadata: Metadata = pageMetadata(
  "Privacy",
  "What the Stroop game stores about you, and why.",
  "/privacy",
);

const UPDATED = formatPageDate(PAGE_UPDATED.privacy);

export default function PrivacyPage() {
  return (
    <main className="shell policy-shell">
      <div className="room-light" aria-hidden />
      <JsonLd data={breadcrumbJsonLd("Privacy", "/privacy")} />
      <article className="paper policy">
        <h1>Privacy</h1>
        <p className="paper-meta">
          Stroop · stroop.lianhonglim.my · last updated {UPDATED}
        </p>

        <hr />

        <p>
          Stroop is a free browser game made by an independent developer. This
          page explains what it stores about you. In short: very little, and
          nothing is sold or used for advertising.
        </p>

        <h2>Playing without an account</h2>
        <p>
          You can play without signing in. Your settings, unlocked modes and
          personal bests are then saved only in your own browser (local
          storage), and clearing your browser data erases them.
        </p>
        <p>
          Your runs still count for the leaderboard. When you start your first
          run, the game creates a guest record with a random username and no
          email address or real name. It stores the same things about your runs
          as for an account: see the list below. After your first score you can
          choose the name that is shown, or keep the random one. If you later
          sign in with Google, your guest scores move to your account.
        </p>

        <h2>Signing in with Google</h2>
        <p>
          Signing in is optional. It keeps your scores and progress on every
          device you use, and is needed to host a versus match. Google&apos;s sign-in button is loaded from Google only
          when you open the sign-in form. When you sign in, Google shares your
          email address, name and profile picture with the game&apos;s sign-in
          service. These are stored as your account record so you can stay
          signed in. The email address is never shown to other players, and your
          Google name and picture are not used in the game.
        </p>
        <p>
          On the leaderboard you appear under a username. You get a random one
          (for example &ldquo;Subject-4821&rdquo;) and can change it at any
          time.
        </p>

        <h2>What is stored for your account or guest record</h2>
        <ul>
          <li>
            Your account record from Google sign-in, or a guest record without
            any of those details, as described above.
          </li>
          <li>Your username.</li>
          <li>
            Runs you play: the mode, your answers and their
            timing, and your score. These are used to check that scores are
            genuine: an automatic check looks at how human the timing is, and
            a top score that looks unusual may be held until someone reviews
            it by hand.
          </li>
          <li>
            If you are barred from ranked play for breaking the fair
            play rules, a note of that and the reason.
          </li>
          <li>Your best score and average reaction time for each mode.</li>
          <li>
            If you sign in: your unlocked modes and personal bests, so they follow you to other
            devices. The first time you sign in, the progress you made as a
            guest on that device is copied to your account.
          </li>
        </ul>

        <h2>Versus matches</h2>
        <p>
          Hosting a match needs an account. Joining one from a link doesn&apos;t:
          you type a nickname, and it is shown to the person you play. For each
          match we store the players&apos; names, points, wrong answers and average
          reaction time so the server can decide who won. Matches don&apos;t appear on the
          leaderboard. They are kept for at least a day and deleted the next
          time someone opens a new match.
        </p>
        <p>
          To stop people guessing match codes, joining also stores a scrambled
          (hashed) form of your IP address and the time. Entries older than an
          hour are deleted the next time someone joins a match.
        </p>

        <h2>What is public</h2>
        <p>
          Your username, your best scores and your average reaction time can
          appear on the leaderboard. Nothing else about you is shown.
        </p>

        <h2>Bot check</h2>
        <p>
          When you start a run that can count for the leaderboard, or open or
          join a versus match, Cloudflare Turnstile checks in the background that you are not a bot.
          It loads once you are past the opening sound screen. Cloudflare
          processes technical information about your browser and connection to
          do this. There is no puzzle to solve.
        </p>

        <h2>Services the game uses</h2>
        <ul>
          <li>
            <strong>Cloudflare</strong> hosts the website and runs the bot
            check. Like any web host, it receives your IP address and browser
            details when you load the page.
          </li>
          <li>
            <strong>Supabase</strong> stores accounts, usernames and scores, and
            handles sign-in. It also passes live updates between the two
            players of a versus match.
          </li>
          <li>
            <strong>Google</strong> provides the &ldquo;Sign in with
            Google&rdquo; option.
          </li>
        </ul>
        <p>
          The game has no ads, no analytics and no tracking cookies. Signing in,
          or playing as a guest, keeps a session token in your browser so the
          game knows which scores are yours.
        </p>

        <h2>Deleting your data</h2>
        <p>
          Your account data is kept until you delete it. Choose{" "}
          <em>Delete account</em> in the game&apos;s account menu to remove your
          account, username, runs and scores permanently. Guests have{" "}
          <em>Remove my scores</em> in the same place, under <em>Guest</em>. It
          needs the browser you played in: once its data is cleared, the game
          can no longer tell which scores were yours.
          {CONTACT_EMAIL && (
            <>
              {" "}
              You can also email{" "}
              <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> to ask for
              your data to be deleted or to ask what is stored.
            </>
          )}
        </p>

        <h2>Changes</h2>
        <p>
          If this policy changes, the date at the top of this page will be
          updated. The rules for playing are in the{" "}
          <Link href="/terms">terms of service</Link>.
        </p>

        <div className="paper-actions">
          <Link className="act" href="/">
            ◂ Back to the game
          </Link>
        </div>
      </article>
      <div className="grain" aria-hidden />
      <div className="vignette" aria-hidden />
    </main>
  );
}
