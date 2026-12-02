import {
  REQUEST_LABELS,
  REQUEST_TONES,
  SEVERITY_DOTS,
  SEVERITY_LABELS,
  SEVERITY_TONES,
  formatDate,
} from '../lib/labels.ts';
import type { AnalysisResult } from '../lib/types.ts';
import { Badge, Card, CardTitle, cn } from './ui.tsx';

const SEVERITY_ORDER = ['high', 'medium', 'low'];

const List = ({ items, empty }: { items: string[]; empty: string }) =>
  items.length ? (
    <ul className="list-disc space-y-1 pl-5 text-sm">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  ) : (
    <p className="text-sm text-muted">{empty}</p>
  );

/** Le sort de mes demandes : ce qu'on regarde en premier sur une v2. */
export const RequestsList = ({ requests }: { requests: AnalysisResult['requests'] }) => (
  <ul className="space-y-2 text-sm">
    {requests.map((r, index) => (
      <li key={index} className="flex items-start gap-2">
        <Badge className={cn('mt-0.5', REQUEST_TONES[r.status])}>{REQUEST_LABELS[r.status]}</Badge>
        <span>
          <span className="font-medium">{r.request}</span>
          <span className="block text-muted">{r.detail}</span>
        </span>
      </li>
    ))}
  </ul>
);

export const ChangesList = ({ changes }: { changes: AnalysisResult['changes'] }) => (
  <ul className="space-y-3 text-sm">
    {changes.map((c, index) => (
      <li key={index}>
        <span className="font-medium">{c.clause}</span>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          <p className="rounded-md bg-danger/5 px-2 py-1 text-muted line-through decoration-danger/40">
            {c.before || '—'}
          </p>
          <p className="rounded-md bg-ok/10 px-2 py-1">{c.after || '—'}</p>
        </div>
        <p className="mt-1 text-muted">{c.assessment}</p>
      </li>
    ))}
  </ul>
);

export const AnalysisView = ({ result }: { result: AnalysisResult }) => (
  <div className="space-y-4">
    <Card className="border-accent/30">
      <CardTitle>TL;DR</CardTitle>
      <p className="text-[15px] leading-relaxed">{result.tldr}</p>
      <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">Parties</dt>
          <dd>{result.parties}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Rémunération</dt>
          <dd>{result.amount}</dd>
        </div>
      </dl>
    </Card>

    {result.requests.length ? (
      <Card>
        <CardTitle>Mes demandes sur la version précédente</CardTitle>
        <RequestsList requests={result.requests} />
      </Card>
    ) : null}

    {result.changes.length ? (
      <Card>
        <CardTitle>Ce qui a changé</CardTitle>
        <ChangesList changes={result.changes} />
      </Card>
    ) : null}

    {result.redFlags.length ? (
      <Card>
        <CardTitle>Signaux d’alerte</CardTitle>
        <ul className="space-y-2">
          {[...result.redFlags]
            .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
            .map((flag, index) => (
              <li
                key={index}
                className={cn('rounded-lg border p-3', SEVERITY_TONES[flag.severity])}
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  <span
                    className={cn('size-2 shrink-0 rounded-full', SEVERITY_DOTS[flag.severity])}
                  />
                  {flag.title}
                  <span className="ml-auto text-xs font-normal text-muted">
                    {SEVERITY_LABELS[flag.severity]} · {flag.clause}
                  </span>
                </div>
                <p className="mt-1 text-sm">{flag.detail}</p>
              </li>
            ))}
        </ul>
      </Card>
    ) : null}

    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardTitle>À faire pour la vidéo</CardTitle>
        <List items={result.mustDo} empty="Rien de précisé." />
      </Card>
      <Card>
        <CardTitle>À ne pas faire</CardTitle>
        <List items={result.mustNotDo} empty="Rien de précisé." />
      </Card>
    </div>

    <div className="grid gap-4 md:grid-cols-2">
      <Card>
        <CardTitle>Échéances</CardTitle>
        {result.deadlines.length ? (
          <ul className="space-y-1.5 text-sm">
            {result.deadlines.map((d, index) => (
              <li key={index} className="flex gap-3">
                <span className="w-24 shrink-0 font-medium tabular-nums">
                  {d.date ? formatDate(d.date) : '—'}
                </span>
                <span>{d.label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Aucune échéance trouvée.</p>
        )}
      </Card>
      <Card>
        <CardTitle>Points clés</CardTitle>
        <dl className="space-y-2 text-sm">
          {result.keyPoints.map((p, index) => (
            <div key={index}>
              <dt className="font-medium">{p.label}</dt>
              <dd className="text-muted">{p.detail}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>

    {result.negotiationPoints.length ? (
      <Card>
        <CardTitle>Encore à négocier</CardTitle>
        <ul className="space-y-2 text-sm">
          {result.negotiationPoints.map((p, index) => (
            <li key={index}>
              <span className="font-medium">{p.clause}</span> — {p.ask}
              <span className="block text-muted">{p.why}</span>
            </li>
          ))}
        </ul>
      </Card>
    ) : null}
  </div>
);
