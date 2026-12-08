import type { PointerEvent } from 'react';
import { Tag } from 'tdesign-react';
import type { OppCard } from '../api';
import { formatCents, formatDateTime, formatDuration } from '../utils/format';

interface Props {
  card: OppCard;
  dragging: boolean;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onOpenHistory: () => void;
}

export function OpportunityCard({ card, dragging, onPointerDown, onOpenHistory }: Props) {
  return (
    <article
      className={`card${dragging ? ' is-dragging' : ''}`}
      data-testid={`card-${card.id}`}
      data-card-id={card.id}
      data-card-stage={card.stage}
      aria-label={`${card.title}，当前阶段 ${card.stage_name}`}
      onPointerDown={onPointerDown}
    >
      <div className="card-head">
        <span className="card-title">{card.title}</span>
        {card.is_overdue ? (
          <span data-testid={`overdue-tag-${card.id}`}>
            <Tag theme="danger" variant="light">
              阶段超时
            </Tag>
          </span>
        ) : null}
      </div>

      <dl className="card-meta">
        <div>
          <dt>联系人</dt>
          <dd>{card.contact_name}</dd>
        </div>
        <div>
          <dt>负责人</dt>
          <dd>{card.owner_name}</dd>
        </div>
        <div>
          <dt>商机金额</dt>
          <dd>{formatCents(card.expected_amount_cents)}</dd>
        </div>
      </dl>

      <div className="card-foot">
        <span data-testid={`dwell-${card.id}`}>已停留 {formatDuration(card.stage_elapsed_seconds)}</span>
        <button
          type="button"
          className="link-button"
          data-testid={`history-link-${card.id}`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onOpenHistory();
          }}
        >
          阶段历史
        </button>
      </div>

      <div className="card-sla">
        阶段时限：{card.stage_sla_days === null ? '无' : `${card.stage_sla_days} 天`}
        {card.stage_deadline_at ? ` · 截止 ${formatDateTime(card.stage_deadline_at)}` : ''}
      </div>
    </article>
  );
}
