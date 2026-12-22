"use client";
import type { LiveSourceInfo } from "@/lib/liveSource";
import { LiveMic } from "./LiveMic";
import { MicAccess } from "./MicAccess";
import { useStation } from "./StationProvider";

const Row = ({ k, v, missing }: { k: string; v: string | null; missing?: string }) => (
  <div className="flex justify-between gap-4 py-2 text-sm" data-testid={`live-row-${k.toLowerCase().replace(/\W+/g, "-")}`}>
    <dt className="shrink-0 text-muted">{k}</dt>
    <dd className="min-w-0 break-words text-right font-mono text-xs text-on-surface">{v ?? <span className="text-subtle">{missing ?? "Copy it from AzuraCast"}</span>}</dd>
  </div>
);

/** Read-only: no request is made from here except the station poll the shell already runs. */
export function LiveView({ info, canGrant }: { info: LiveSourceInfo; canGrant: boolean }) {
  const { data } = useStation();
  const s = data?.station;
  const live = s?.isLiveDj === true;
  return (
    <div className="space-y-4">
      <section className="panel" aria-labelledby="live-status-h">
        <div className="panel-h" id="live-status-h">Live status</div>
        <div className="px-4 py-3 text-sm" data-testid="live-status" aria-live="polite">
          {!s ? <span className="text-subtle">Checking…</span>
            : s.mode !== "live" ? <span className="text-subtle">Not connected to AzuraCast, so the live status is unknown.</span>
            : live ? <span className="font-semibold text-on-surface">On air live: {s.djName ?? "Live DJ"}</span>
            : <span className="text-on-surface">Nobody is live. The AutoDJ is playing.</span>}
        </div>
      </section>

      <LiveMic />
      {canGrant && <MicAccess />}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <section className="panel" aria-labelledby="live-conn-h">
          <div className="panel-h" id="live-conn-h">Connection details</div>
          <dl className="divide-y divide-line px-4">
            <Row k="Server (host)" v={info.host} />
            <Row k="Port" v={info.port === null ? null : String(info.port)} />
            <Row k="Mount point" v={info.mount} missing="Usually / : copy it from AzuraCast" />
            <Row k="Username" v="Your AzuraCast streamer name" />
            <Row k="Password" v="Set in AzuraCast. Never shown here." />
          </dl>
          <p className="px-4 pb-3 text-xs text-subtle" data-testid="live-conn-note">
            Create the streamer in AzuraCast (Station &gt; Streamers / DJs) and copy the exact host, port and mount shown there.
            {info.host === null || info.port === null ? " To show them on this page, set LIVE_SOURCE_HOST, LIVE_SOURCE_PORT and LIVE_SOURCE_MOUNT in cr/.env.local and restart." : ""}
            {info.hostFrom === "AZURACAST_BASE_URL" ? " The host is taken from AZURACAST_BASE_URL." : ""}
          </p>
        </section>

        <section className="panel" aria-labelledby="live-how-h">
          <div className="panel-h" id="live-how-h">Or go live with BUTT or Mixxx</div>
          <div className="space-y-3 px-4 py-3 text-sm text-muted">
            <div><h3 className="font-semibold text-on-surface">BUTT</h3>
              <ol className="ml-5 list-decimal space-y-1"><li>Settings &gt; Main &gt; Server &gt; Add: type Icecast, then the host, port, username and password above.</li><li>Settings &gt; Audio: pick the microphone as the audio device.</li><li>Press the play button (Connect). The status above changes to live within a few seconds.</li></ol></div>
            <div><h3 className="font-semibold text-on-surface">Mixxx</h3>
              <ol className="ml-5 list-decimal space-y-1"><li>Preferences &gt; Live Broadcasting: type Icecast 2, then the host, port, mount, login and password above.</li><li>Preferences &gt; Sound Hardware: set the microphone as the Microphone input.</li><li>Enable Live Broadcasting (Options menu) and switch the microphone on.</li></ol></div>
            <p>To stop, disconnect in the program. The AutoDJ takes over again.</p>
            <p data-testid="live-announcements-note">Announcements sent from the Control Room while someone is live still play: a normal one lowers the voice and music like it lowers the AutoDJ, a forced one replaces it. With BUTT or Mixxx the microphone audio goes straight to AzuraCast, not through the Control Room; the button above sends it through the Control Room server.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
