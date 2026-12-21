import { env } from "./env.js";
import { logger } from "./lib/logger.js";
import { checkDeliveries } from "./services/deliveryService.js";
import { escalateDue } from "./services/escalationService.js";
import { recoverInterrupted, sendDueFollowUps } from "./services/followUpService.js";
import { detectHandoffs } from "./services/handoffWatch.js";
import { detectRepAcks } from "./services/repAckWatch.js";
import { detectBuyerTaps } from "./services/buyerTapWatch.js";
import { detectUnsavedVisits } from "./services/visitWatch.js";
import { kipps, type KippsChat } from "./lib/kipps.js";
import { pollKippsQualifications } from "./services/kippsPoll.js";
import { retryFailedSyncs } from "./services/kippsSync.js";
import { getEscalationSetting } from "./services/workspaceSettings.js";

const KEEP_AWAKE_MS = 10 * 60_000;

/**
 * In-process worker. Every WORKER_INTERVAL_SECONDS: hand chats to a person when Riya said her handoff
 * line (Kipps does not reliably call our handoff hook), move overdue escalations to the backup rep,
 * send due follow-ups (visit reminder, warm nurture), read back whether recent WhatsApp sends
 * reached the phone (Meta can drop an accepted message later), and retry new leads whose Kipps sync failed.
 * Every KIPPS_POLL_SECONDS (when a Triage campaign is set): read new qualification results from Kipps.
 * A tick never overlaps the previous one. State lives in Postgres, so a restart just carries on.
 */
export function startWorker(): () => void {
  if (!env.WORKER_ENABLED) {
    logger.info("worker disabled (WORKER_ENABLED=false)");
    return () => undefined;
  }

  let running = false;
  let lastPoll = 0;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // First, and on its own: a Kipps outage here must not hold up escalations or follow-ups.
      // One read of the agent's chats serves both watchers (handoff line, rep's "Call kar liya" tap).
      let chats: Promise<KippsChat[]> | undefined;
      const loadChats = () => (chats ??= kipps.recentChats());
      const handed = await detectHandoffs(undefined, kipps.isConfigured() && env.KIPPS_WHATSAPP_AGENT_ID ? loadChats : undefined).catch((err: unknown) => {
        logger.warn({ err }, "reading agent chats for handoffs failed");
        return 0;
      });
      if (handed > 0) logger.info({ handed }, "chats handed to a person (agent's handoff line)");

      // Before escalateDue, so a rep who tapped is not timed out on this same tick.
      const repAcks = await detectRepAcks(undefined, kipps.isConfigured() && env.KIPPS_WHATSAPP_AGENT_ID ? loadChats : undefined).catch((err: unknown) => {
        logger.warn({ err }, "reading agent chats for rep acks failed");
        return 0;
      });
      if (repAcks > 0) logger.info({ repAcks }, "escalations acked from the rep's card button");

      // The buyer's taps (call offer, visit day, feedback, opt-in), from the same read.
      const taps = await detectBuyerTaps(undefined, kipps.isConfigured() && env.KIPPS_WHATSAPP_AGENT_ID ? loadChats : undefined).catch((err: unknown) => {
        logger.warn({ err }, "reading agent chats for buyer taps failed");
        return 0;
      });
      if (taps > 0) logger.info({ taps }, "buyer taps handled");

      // After the taps, so a START has reopened the lead: visits Riya confirmed but never saved.
      const visits = await detectUnsavedVisits(undefined, kipps.isConfigured() && env.KIPPS_WHATSAPP_AGENT_ID ? loadChats : undefined).catch((err: unknown) => {
        logger.warn({ err }, "reading agent chats for unsaved visits failed");
        return 0;
      });
      if (visits > 0) logger.info({ visits }, "visits confirmed in the chat saved");

      const moved = await escalateDue();
      if (moved > 0) logger.info({ moved }, "escalations moved to backup rep");

      const followUps = await sendDueFollowUps();
      if (followUps > 0) logger.info({ followUps }, "follow-ups sent");

      const settled = await checkDeliveries();
      if (settled > 0) logger.info({ settled }, "WhatsApp delivery status read back");

      const retried = await retryFailedSyncs();
      if (retried > 0) logger.info({ retried }, "failed Kipps syncs retried");

      if (env.KIPPS_TRIAGE_CAMPAIGN_ID && Date.now() - lastPoll >= env.KIPPS_POLL_SECONDS * 1000) {
        lastPoll = Date.now();
        await pollKippsQualifications();
      }
    } catch (err) {
      logger.error({ err }, "worker tick failed");
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => void tick(), env.WORKER_INTERVAL_SECONDS * 1000);
  timer.unref();
  // Render's free plan stops a service 15 minutes after its last web request, and this worker with it: reminders
  // and the backup rep would wait for the next visitor. One request to our own public address keeps it up.
  // Render sets RENDER_EXTERNAL_URL itself, so nothing happens anywhere else.
  const self = process.env.RENDER_EXTERNAL_URL;
  const awake = self
    ? setInterval(() => void fetch(new URL("/health", self), { signal: AbortSignal.timeout(20_000) }).catch((err: unknown) => logger.warn({ err }, "keep-awake request failed")), KEEP_AWAKE_MS)
    : undefined;
  awake?.unref();
  void recoverInterrupted()
    .then((n) => n > 0 && logger.info({ n }, "follow-ups interrupted by a restart put back in line"))
    .catch((err: unknown) => logger.error({ err }, "recovering interrupted follow-ups failed"))
    .finally(() => void tick());
  void getEscalationSetting()
    .then((backup) =>
      logger.info(
        { everySeconds: env.WORKER_INTERVAL_SECONDS, escalationMinutes: backup.minutes, escalationMinutesSource: backup.source, kippsPoll: Boolean(env.KIPPS_TRIAGE_CAMPAIGN_ID) },
        "worker started",
      ),
    )
    .catch((err: unknown) => logger.error({ err }, "worker started; backup window unreadable"));
  return () => {
    clearInterval(timer);
    clearInterval(awake);
  };
}
