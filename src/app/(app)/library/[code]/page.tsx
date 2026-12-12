import type { Metadata } from "next";
import { formConfigOf } from "@/lib/content-form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChangeHistory } from "@/components/audit/ChangeHistory";
import { AssetDialogButton } from "@/components/content/AssetDialogButton";
import { ClientLogo } from "@/components/content/ClientLogo";
import styles from "@/components/content/content.module.scss";
import {
  describeForm,
  fileUrl,
  MODE_LABEL,
  scopeLabel,
  STATUS_LABEL,
  STATUS_TONE,
  TYPE_LABEL,
} from "@/components/content/labels";
import { PreviewButton } from "@/components/content/PreviewButton";
import { ShareButton } from "@/components/content/ShareButton";
import { ShareLinksTable } from "@/components/content/ShareLinksTable";
import { RetireButton } from "@/components/content/RetireButton";
import { UploadVersionButton } from "@/components/content/UploadVersionButton";
import { formatBytes } from "@/components/ai-resources/labels";
import { Badge } from "@/components/ui/Badge";
import { StatusMessage } from "@/components/ui/StatusMessage";
import { getDb } from "@/lib/db/client";
import { CONTENT_TYPES, type ContentType } from "@/lib/db/enums";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { formatIst } from "@/lib/time";
import { baseCandidates, companyChoices, getAsset } from "@/server/content/assets";
import { getContentSettings } from "@/server/content/settings";
import { listShareLinks } from "@/server/content/share";
import { assetAnalytics, listResponses } from "@/server/content/insights";
import { AssetAnalyticsView } from "@/components/content/AssetAnalyticsView";
import { ResponsesTable } from "@/components/content/ResponsesTable";
import { RequestActions } from "@/components/content/RequestActions";
import { UpdateRequestButton } from "@/components/content/UpdateRequestButton";
import {
  REQUEST_STATUS_LABEL,
  REQUEST_STATUS_TONE,
  requestFileUrl,
} from "@/components/content/labels";
import { listUpdateRequests, OPEN_STATUSES } from "@/server/content/requests";
import { REQUEST_CODES_IN_TEXT } from "@/lib/validation/youtube";

export const metadata: Metadata = { title: "Asset" };

export default function AssetPage({ params, searchParams }: PageProps<"/library/[code]">) {
  return (
    <Suspense fallback={<StatusMessage title="Loading…" />}>
      <Asset params={params} searchParams={searchParams} />
    </Suspense>
  );
}

// Phase 4 (D-075): Shares (key "links", kept for old addresses), Analytics and Responses.
const TABS = [
  { key: "overview", label: "Overview" },
  { key: "links", label: "Shares" },
  { key: "analytics", label: "Analytics" },
  { key: "responses", label: "Responses" },
  { key: "versions", label: "Versions" },
  { key: "requests", label: "Update requests" },
] as const;
type Tab = (typeof TABS)[number]["key"];

async function Asset({
  params,
  searchParams,
}: Pick<PageProps<"/library/[code]">, "params" | "searchParams">) {
  const viewer = await requireUser();
  const { code } = await params;
  const sp = await searchParams;
  const tab: Tab = TABS.find((t) => t.key === sp.tab)?.key ?? "overview";
  if (!/^[A-Za-z]{3,4}-\d{3,6}$/.test(code)) notFound();
  const db = getDb();
  const got = await getAsset(db, viewer, decodeURIComponent(code));
  if (!got) notFound();
  const { asset: a, versions, current, outline } = got;
  const canManage = can(viewer, "content.manage");
  const canShare = can(viewer, "content.share");
  const [settings, links, requests, analytics, responses, companies, ...bases] = await Promise.all([
    getContentSettings(db, viewer),
    listShareLinks(db, { assetId: a.id, limit: 500 }),
    listUpdateRequests(db, viewer, { assetId: a.id }),
    tab === "analytics" ? assetAnalytics(db, a.id) : null,
    tab === "responses" ? listResponses(db, { assetId: a.id, limit: 500 }) : [],
    canManage ? companyChoices(db) : Promise.resolve([]),
    ...CONTENT_TYPES.map((t) => (canManage ? baseCandidates(db, t) : Promise.resolve([]))),
  ]);
  const basesByType = Object.fromEntries(CONTENT_TYPES.map((t, i) => [t, bases[i]])) as Record<
    ContentType,
    { code: string; title: string }[]
  >;
  const isDeck = a.type === "deck";
  const openRequests = requests.filter((r) => OPEN_STATUSES.includes(r.status));
  const tabKey = isDeck ? "decks" : a.type === "tutorial" ? "tutorials" : "demos";

  return (
    <>
      <p className={styles.muted}>
        <Link href={`/library?tab=${tabKey}`}>← Content Library</Link>
      </p>
      <section className={styles.card} aria-label={`${a.code} ${a.title}`}>
        <div className={styles.header}>
          <div>
            <span className={styles.code}>
              {a.code} · {TYPE_LABEL[a.type]}
            </span>
            <h1 className={styles.title}>{a.title}</h1>
            <div className={styles.badges}>
              <Badge tone={a.scope === "client" ? "primary" : "neutral"}>
                {scopeLabel(a.scope, a.companyName)}
              </Badge>
              <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
              <Badge tone="neutral">
                {a.currentVersion ? `Version ${a.currentVersion}` : "No upload yet"}
              </Badge>
              {openRequests.length > 0 && (
                <Link href={`/library/${a.code}?tab=requests`}>
                  <Badge tone="warning">Update requested</Badge>
                </Link>
              )}
            </div>
            <p className={styles.muted}>
              Updated {formatIst(a.updatedAt)}
              {a.updatedByLabel ? ` by ${a.updatedByLabel}` : ""}
            </p>
          </div>
          {(canManage || (canShare && current)) && (
            <div className={styles.actions}>
              {canShare && current && a.status === "ready" && (
                <ShareButton
                  variant="primary"
                  share={{ kind: "asset", assetId: a.id, code: a.code, type: a.type }}
                />
              )}
              {canShare && current && (
                <PreviewButton
                  code={a.code}
                  type={a.type}
                  defaultMode={a.defaultMode ?? settings.defaultMode}
                  defaultForm={formConfigOf(a.defaultFormConfig) ?? settings.defaultFormConfig}
                />
              )}
              {canShare && a.status !== "retired" && (
                <UpdateRequestButton code={a.code} title={a.title} />
              )}
              {canManage && (
                <>
                  <UploadVersionButton code={a.code} type={a.type} hasVersion={Boolean(current)} />
                  <AssetDialogButton
                    mode="edit"
                    companies={companies}
                    bases={basesByType}
                    asset={{
                      code: a.code,
                      type: a.type,
                      title: a.title,
                      description: a.description,
                      scope: a.scope,
                      companyId: a.companyId,
                      baseAssetCode: a.baseAssetCode,
                      status: a.status,
                      tags: a.tags,
                      defaultMode: a.defaultMode,
                      defaultFormConfig: formConfigOf(a.defaultFormConfig),
                      estimatedMinutes: a.estimatedMinutes,
                      notes: a.notes,
                      deckDownload: a.deckDownload,
                      hasPptx: Boolean(current?.pptxPath),
                      updatedAt: a.updatedAt.toISOString(),
                    }}
                  />
                  {a.status !== "retired" && <RetireButton code={a.code} title={a.title} />}
                </>
              )}
            </div>
          )}
        </div>
      </section>

      <nav className={styles.tabs} aria-label="Asset sections">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/library/${a.code}?tab=${t.key}`}
            className={t.key === tab ? styles.tabActive : styles.tab}
            aria-current={t.key === tab ? "page" : undefined}
          >
            {t.label}
            {t.key === "versions" ? ` (${versions.length})` : ""}
            {t.key === "links" ? ` (${links.length})` : ""}
            {t.key === "requests" && openRequests.length ? ` (${openRequests.length} open)` : ""}
          </Link>
        ))}
      </nav>

      {tab === "requests" ? (
        requests.length === 0 ? (
          <div className={styles.empty}>
            <StatusMessage title="No update requests">
              <p>
                When something in {a.code} is out of date, click Update demo and say what changed.
              </p>
            </StatusMessage>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table} aria-label="Update requests list">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>What changed</th>
                  <th>Raised</th>
                  <th>Status</th>
                  <th>Answered</th>
                  {canManage && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id} id={r.code}>
                    <td className={styles.nowrap}>{r.code}</td>
                    <td>
                      {r.notes}
                      {r.attachments.length > 0 && (
                        <span className={styles.shots}>
                          {r.attachments.map((f) => (
                            <a
                              key={f.path}
                              href={requestFileUrl(f.path)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={f.name}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element -- a signed-in file, not a static image */}
                              <img src={requestFileUrl(f.path)} alt={`Screenshot ${f.name}`} />
                            </a>
                          ))}
                        </span>
                      )}
                    </td>
                    <td>
                      {formatIst(r.createdAt)}
                      {r.requestedByName ? ` by ${r.requestedByName}` : ""}
                    </td>
                    <td>
                      <Badge tone={REQUEST_STATUS_TONE[r.status]}>
                        {REQUEST_STATUS_LABEL[r.status]}
                      </Badge>
                    </td>
                    <td>
                      {r.resolvedAt ? (
                        <>
                          {r.status === "done" && r.resolvedVersion
                            ? `Version ${r.resolvedVersion} · `
                            : ""}
                          {formatIst(r.resolvedAt)}
                          {r.resolvedByName
                            ? ` by ${r.resolvedByName}${r.updatedVia === "mcp" ? " via Claude" : ""}`
                            : ""}
                          {r.resolutionNote && (
                            <>
                              <br />
                              <span className={styles.muted}>{r.resolutionNote}</span>
                            </>
                          )}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    {canManage && (
                      <td>
                        <RequestActions
                          code={r.code}
                          status={r.status}
                          updatedAt={r.updatedAt.toISOString()}
                          versions={versions.map((v) => v.version)}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tab === "links" ? (
        <ShareLinksTable links={links} viewer={viewer} isDeck={isDeck} />
      ) : tab === "analytics" ? (
        analytics && <AssetAnalyticsView a={analytics} />
      ) : tab === "responses" ? (
        <ResponsesTable rows={responses} />
      ) : tab === "overview" ? (
        <section className={`${styles.card} ${styles.overview}`} aria-label="Overview">
          <div>
            <dl className={styles.details}>
              <dt>Description</dt>
              <dd>{a.description ?? "—"}</dd>
              <dt>Scope</dt>
              <dd>
                {scopeLabel(a.scope, a.companyName)}
                {a.companyId && (
                  <>
                    {" · "}
                    <Link href={`/companies/${a.companyId}`}>Open company</Link>
                  </>
                )}
              </dd>
              {a.scope === "client" && (
                <>
                  <dt>Based on</dt>
                  <dd>
                    {a.baseAssetCode ? (
                      <Link href={`/library/${a.baseAssetCode}`}>{a.baseAssetCode}</Link>
                    ) : (
                      "—"
                    )}
                  </dd>
                </>
              )}
              <dt>Estimated time</dt>
              <dd>{a.estimatedMinutes ? `${a.estimatedMinutes} min` : "—"}</dd>
              {!isDeck && (
                <>
                  <dt>Default mode</dt>
                  <dd>
                    {a.defaultMode
                      ? MODE_LABEL[a.defaultMode]
                      : `${MODE_LABEL[settings.defaultMode]} (Settings default)`}
                  </dd>
                </>
              )}
              <dt>Viewer form</dt>
              <dd>
                {a.defaultFormConfig
                  ? describeForm(a.defaultFormConfig)
                  : `${describeForm(settings.defaultFormConfig)} (Settings default)`}
              </dd>
              {isDeck && (
                <>
                  <dt>Viewers download</dt>
                  <dd>{a.deckDownload === "pptx" ? "The PPTX" : "The PDF"}</dd>
                </>
              )}
              <dt>Tags</dt>
              <dd>{a.tags.length ? a.tags.join(", ") : "—"}</dd>
              <dt>Notes</dt>
              <dd>{a.notes ?? "—"}</dd>
            </dl>
            {a.scope === "client" && a.companyId && (
              <ClientLogo
                code={a.code}
                companyId={a.companyId}
                companyName={a.companyName ?? "this company"}
                hasLogo={Boolean(a.companyLogoPath)}
                version={a.companyLogoPath ?? "none"}
                canManage={canManage}
              />
            )}
            {outline.length > 0 && (
              <>
                <h2 className={styles.sectionTitle}>
                  Chapters and steps (version {a.currentVersion}, {a.stepCount} steps)
                </h2>
                <ol className={styles.outline}>
                  {outline.map((c) => (
                    <li key={c.id}>
                      {c.title}
                      <ol>
                        {c.steps.map((s) => (
                          <li key={s.id}>{s.title}</li>
                        ))}
                      </ol>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
          <div>
            {current?.thumbnailPath ? (
              // eslint-disable-next-line @next/next/no-img-element -- a signed-in file, not a static image
              <img
                src={fileUrl(current.thumbnailPath)}
                alt={`${a.code} thumbnail`}
                className={styles.bigThumb}
              />
            ) : (
              <p className={styles.muted}>
                {current
                  ? isDeck
                    ? `PDF, ${current.pageCount ?? "?"} pages.`
                    : "No thumbnail in this package."
                  : canManage
                    ? "Nothing uploaded yet: use Upload new version."
                    : "Nothing uploaded yet."}
              </p>
            )}
            {current?.pdfPath && (
              <p>
                <a href={fileUrl(current.pdfPath)} target="_blank" rel="noopener noreferrer">
                  Open the PDF
                </a>
              </p>
            )}
          </div>
        </section>
      ) : versions.length === 0 ? (
        <div className={styles.empty}>
          <StatusMessage title="No versions yet">
            <p>
              {canManage
                ? "Upload the first one with Upload new version."
                : "Nothing uploaded yet."}
            </p>
          </StatusMessage>
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table} aria-label="Versions">
            <thead>
              <tr>
                <th>Version</th>
                <th>Change note</th>
                <th>Uploaded</th>
                <th>{isDeck ? "Pages" : "Steps"}</th>
                <th>Size</th>
                <th>Pinned links</th>
                <th>Files</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id}>
                  <td>
                    v{v.version}
                    {v.version === a.currentVersion ? " (current)" : ""}
                  </td>
                  <td>
                    {v.changeNote.split(REQUEST_CODES_IN_TEXT).flatMap((part, i, parts) => {
                      const named = v.changeNote.match(REQUEST_CODES_IN_TEXT) ?? [];
                      return i < parts.length - 1
                        ? [
                            part,
                            <Link
                              key={i}
                              href={`/library/${a.code}?tab=requests#${named[i].toUpperCase()}`}
                            >
                              {named[i].toUpperCase()}
                            </Link>,
                          ]
                        : [part];
                    })}
                    {v.warnings.length > 0 && (
                      <ul className={styles.problems}>
                        {v.warnings.map((w) => (
                          <li key={w} className={styles.muted}>
                            {w}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td>
                    {formatIst(v.createdAt)}
                    {v.uploadedBy ? ` by ${v.uploadedBy}` : ""}
                  </td>
                  <td>{isDeck ? (v.pageCount ?? "?") : v.stepCount}</td>
                  <td>{formatBytes(v.sizeBytes)}</td>
                  <td>{links.filter((l) => l.pinnedVersion === v.version).length}</td>
                  <td>
                    <span className={styles.fileLinks}>
                      {v.packagePath && <a href={fileUrl(v.packagePath, true)}>Zip</a>}
                      {v.pdfPath && <a href={fileUrl(v.pdfPath, true)}>PDF</a>}
                      {v.pptxPath && <a href={fileUrl(v.pptxPath, true)}>PPTX</a>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className={styles.card} aria-label="Change history">
        <ChangeHistory entityType="Content asset" recordId={a.id} />
      </section>
    </>
  );
}
