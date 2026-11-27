import path from "node:path";
import type { Config } from "../config.js";
import { defaultHttp, requestJson, type HttpClient } from "../core/http.js";
import { parseCreativeTag, readJsonIfExists, writeJson, type Workspace } from "../core/store.js";
import type { PublishLog } from "../publish/index.js";
import { tiktokCall } from "../publish/tiktok-ads.js";
import { listAllCreatives } from "../pipeline/stages.js";

/** One creative's performance on one platform, normalised across platforms. */
export interface CreativeMetrics {
  platform: "meta-ads" | "tiktok-ads";
  batchId: string;
  creativeId: string;
  adId: string;
  impressions: number;
  spend: number;
  /** Views that passed the hook: 3-second views on Meta, 2-second views on TikTok. */
  hookViews: number;
  /** Views that held: ThruPlays on Meta, 6-second views on TikTok. */
  holdViews: number;
  clicks: number;
  conversions: number;
  revenue: number;
}

export interface MetricsSnapshot {
  platform: CreativeMetrics["platform"];
  pulledAt: string;
  since: string;
  until: string;
  rows: CreativeMetrics[];
}

const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v) || 0);

function actionValue(list: { action_type: string; value: string }[] | undefined, types: string[]): number {
  return (list ?? []).filter((a) => types.includes(a.action_type)).reduce((sum, a) => Math.max(sum, num(a.value)), 0);
}

const PURCHASE = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];

/** Map platform ad IDs back to creatives using what the publish step recorded. */
export async function adIndex(ws: Workspace, platform: "meta-ads" | "tiktok-ads"): Promise<Map<string, { batchId: string; creativeId: string }>> {
  const index = new Map<string, { batchId: string; creativeId: string }>();
  for (const c of await listAllCreatives(ws)) {
    const log = await readJsonIfExists<PublishLog>(path.join(ws.creativeDir(c.batchId, c.creativeId), "publish.json"));
    const adId = log?.[platform]?.ids.ad;
    if (adId) index.set(adId, c);
  }
  return index;
}

export async function pullMetaMetrics(config: Config, ws: Workspace, since: string, until: string, http: HttpClient = defaultHttp): Promise<CreativeMetrics[]> {
  const token = config.meta.accessToken;
  if (!token || !config.meta.adAccountId) throw new Error("META_ACCESS_TOKEN and META_AD_ACCOUNT_ID are required");
  const index = await adIndex(ws, "meta-ads");
  const params = new URLSearchParams({
    level: "ad",
    fields: "ad_id,ad_name,impressions,spend,clicks,inline_link_clicks,actions,action_values,video_thruplay_watched_actions",
    time_range: JSON.stringify({ since, until }),
    filtering: JSON.stringify([{ field: "ad.name", operator: "CONTAIN", value: "[vvs:" }]),
    limit: "500",
    access_token: token,
  });
  let url: string | undefined = `https://graph.facebook.com/${config.meta.apiVersion}/act_${config.meta.adAccountId}/insights?${params}`;
  const rows: CreativeMetrics[] = [];
  while (url) {
    const page: { data: any[]; paging?: { next?: string } } = await requestJson(http, url);
    for (const r of page.data) {
      const who = index.get(r.ad_id) ?? parseCreativeTag(r.ad_name);
      if (!who) continue;
      rows.push({
        platform: "meta-ads",
        ...who,
        adId: r.ad_id,
        impressions: num(r.impressions),
        spend: num(r.spend),
        // In Meta's insights, the "video_view" action counts 3-second video views.
        hookViews: actionValue(r.actions, ["video_view"]),
        holdViews: actionValue(r.video_thruplay_watched_actions, ["video_view"]),
        clicks: num(r.inline_link_clicks ?? r.clicks),
        conversions: actionValue(r.actions, PURCHASE),
        revenue: actionValue(r.action_values, PURCHASE),
      });
    }
    url = page.paging?.next;
  }
  return rows;
}

export async function pullTikTokMetrics(config: Config, ws: Workspace, since: string, until: string, http: HttpClient = defaultHttp): Promise<CreativeMetrics[]> {
  const t = config.tiktokAds;
  if (!t.accessToken || !t.advertiserId) throw new Error("TIKTOK_ADS_ACCESS_TOKEN and TIKTOK_ADVERTISER_ID are required");
  const index = await adIndex(ws, "tiktok-ads");
  const rows: CreativeMetrics[] = [];
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({
      advertiser_id: t.advertiserId,
      report_type: "BASIC",
      data_level: "AUCTION_AD",
      dimensions: JSON.stringify(["ad_id"]),
      metrics: JSON.stringify(["ad_name", "spend", "impressions", "clicks", "video_watched_2s", "video_watched_6s", "conversion"]),
      start_date: since,
      end_date: until,
      page: String(page),
      page_size: "1000",
    });
    const data = await tiktokCall<{ list: { dimensions: { ad_id: string }; metrics: Record<string, string> }[]; page_info?: { total_page?: number } }>(
      http,
      t.accessToken,
      `/report/integrated/get/?${params}`,
      { method: "GET" },
    );
    for (const r of data.list) {
      const who = index.get(r.dimensions.ad_id) ?? parseCreativeTag(r.metrics.ad_name);
      if (!who) continue;
      rows.push({
        platform: "tiktok-ads",
        ...who,
        adId: r.dimensions.ad_id,
        impressions: num(r.metrics.impressions),
        spend: num(r.metrics.spend),
        hookViews: num(r.metrics.video_watched_2s),
        holdViews: num(r.metrics.video_watched_6s),
        clicks: num(r.metrics.clicks),
        conversions: num(r.metrics.conversion),
        revenue: 0,
      });
    }
    if (!data.page_info?.total_page || page >= data.page_info.total_page) break;
  }
  return rows;
}

export async function saveSnapshot(ws: Workspace, snapshot: MetricsSnapshot): Promise<string> {
  const file = path.join(ws.metricsDir(), `${snapshot.pulledAt.replace(/[:.]/g, "-")}-${snapshot.platform}.json`);
  await writeJson(file, snapshot);
  return file;
}

