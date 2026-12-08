import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Button, Dialog, Textarea } from 'tdesign-react';
import { api, type HistoryEntry, type OppCard, type ReminderItem, type StageDef } from '../api';
import { formatDuration, messageOf } from '../utils/format';
import { HistoryDialog } from './HistoryDialog';
import { OpportunityCard } from './OpportunityCard';

interface DragState {
  cardId: string;
  fromStage: string;
  x: number;
  y: number;
  overStage: string | null;
  active: boolean;
}

interface RollbackDraft {
  card: OppCard;
  toStage: string;
}

interface ToastState {
  tone: 'success' | 'error';
  text: string;
}

function stageUnderPointer(x: number, y: number): string | null {
  const element = document.elementFromPoint(x, y) as HTMLElement | null;
  const column = element?.closest('[data-stage-column]') as HTMLElement | null;
  return column?.dataset.stageColumn ?? null;
}

export function FunnelBoard() {
  const [stages, setStages] = useState<StageDef[]>([]);
  const [cards, setCards] = useState<OppCard[]>([]);
  const [clockText, setClockText] = useState('');
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [rollback, setRollback] = useState<RollbackDraft | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [historyCard, setHistoryCard] = useState<OppCard | null>(null);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const dragRef = useRef<{ card: OppCard; startX: number; startY: number; active: boolean } | null>(null);
  const dropRef = useRef<(card: OppCard, toStage: string) => void>(() => undefined);

  const reload = useCallback(async () => {
    const [funnel, pending, clock] = await Promise.all([api.funnel(), api.pendingReminders(), api.clock()]);
    setStages(funnel.stages);
    setCards(funnel.cards);
    setReminders(pending.items);
    setClockText(clock.now);
  }, []);

  useEffect(() => {
    void reload().catch((error) => setToast({ tone: 'error', text: messageOf(error) }));
  }, [reload]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const submitMove = useCallback(
    async (card: OppCard, toStage: string, rollbackReason?: string) => {
      const snapshot = cards;
      const targetLabel = stages.find((stage) => stage.key === toStage)?.label ?? toStage;
      setBusy(true);
      setCards((previous) =>
        previous.map((item) =>
          item.id === card.id ? { ...item, stage: toStage, stage_name: targetLabel } : item,
        ),
      );
      // 只有阶段提交失败才撤销乐观更新；提交成功后的看板刷新失败不应把卡片退回原列
      try {
        const result = await api.moveStage(card.id, toStage, card.stage, rollbackReason);
        setRollback(null);
        setReason('');
        setToast({
          tone: 'success',
          text: `${rollbackReason ? '已回退至' : '已推进至'}「${result.opportunity.stage_name}」`,
        });
      } catch (error) {
        setCards(snapshot);
        setToast({ tone: 'error', text: messageOf(error) });
        if (rollbackReason) setReasonError(messageOf(error));
        setBusy(false);
        return;
      }
      setBusy(false);
      await reload().catch((error) => setToast({ tone: 'error', text: messageOf(error) }));
    },
    [cards, stages, reload],
  );

  const handleDrop = useCallback(
    (card: OppCard, toStage: string) => {
      const fromIndex = stages.findIndex((stage) => stage.key === card.stage);
      const toIndex = stages.findIndex((stage) => stage.key === toStage);
      if (fromIndex < 0 || toIndex < 0 || toIndex === fromIndex) return;
      if (toIndex < fromIndex) {
        setRollback({ card, toStage });
        setReason('');
        setReasonError('');
        return;
      }
      // 向前推进：允许提交，跳级由后端返回 409，前端回滚
      void submitMove(card, toStage);
    },
    [stages, submitMove],
  );

  dropRef.current = handleDrop;

  useEffect(() => {
    const onPointerMove = (event: globalThis.PointerEvent) => {
      const session = dragRef.current;
      if (!session) return;
      const moved = Math.hypot(event.clientX - session.startX, event.clientY - session.startY);
      if (!session.active && moved < 6) return;
      session.active = true;
      setDrag({
        cardId: session.card.id,
        fromStage: session.card.stage,
        x: event.clientX,
        y: event.clientY,
        overStage: stageUnderPointer(event.clientX, event.clientY),
        active: true,
      });
    };

    const onPointerUp = (event: globalThis.PointerEvent) => {
      const session = dragRef.current;
      if (!session) return;
      dragRef.current = null;
      const targetStage = stageUnderPointer(event.clientX, event.clientY);
      setDrag(null);
      if (session.active && targetStage && targetStage !== session.card.stage) {
        dropRef.current(session.card, targetStage);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const startDrag = (event: PointerEvent<HTMLElement>, card: OppCard) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea')) return;
    dragRef.current = { card, startX: event.clientX, startY: event.clientY, active: false };
  };

  const openHistory = async (card: OppCard) => {
    setHistoryCard(card);
    setHistoryEntries([]);
    setHistoryLoading(true);
    try {
      const data = await api.history(card.id);
      setHistoryEntries(data.items);
    } catch (error) {
      setToast({ tone: 'error', text: messageOf(error) });
    } finally {
      setHistoryLoading(false);
    }
  };

  const scanReminders = async () => {
    try {
      const result = await api.scanReminders();
      setToast({
        tone: 'success',
        text: `提醒任务完成：新增 ${result.created} 条，已存在 ${result.duplicates} 条`,
      });
      await reload();
    } catch (error) {
      setToast({ tone: 'error', text: messageOf(error) });
    }
  };

  const ackReminder = async (item: ReminderItem) => {
    try {
      await api.ackReminder(item.id);
      await reload();
    } catch (error) {
      setToast({ tone: 'error', text: messageOf(error) });
    }
  };

  const confirmRollback = () => {
    if (!rollback) return;
    if (!reason.trim()) {
      setReasonError('回退原因不能为空');
      return;
    }
    void submitMove(rollback.card, rollback.toStage, reason.trim());
  };

  const cardsByStage = useMemo(() => {
    const grouped: Record<string, OppCard[]> = {};
    for (const stage of stages) grouped[stage.key] = [];
    for (const card of cards) (grouped[card.stage] ??= []).push(card);
    return grouped;
  }, [cards, stages]);

  const pendingCount = reminders.length;
  const draggedCard = drag ? cards.find((card) => card.id === drag.cardId) : undefined;

  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar-main">
          <h1 data-testid="board-title">招商漏斗看板</h1>
          <p className="subtitle">
            S3-SALES 业务员工作台 · 当前操作人 <span data-testid="current-operator">顾问 A</span> · 业务时钟{' '}
            <span data-testid="clock-now">{clockText.replace('T', ' ').replace('Z', ' UTC')}</span>
          </p>
        </div>
        <div className="topbar-actions">
          <Button
            theme="primary"
            variant="outline"
            data-testid="reminder-bell"
            onClick={() => setReminderOpen(true)}
          >
            阶段超时提醒
            <span className="reminder-count" data-testid="reminder-count">
              {pendingCount}
            </span>
          </Button>
        </div>
      </header>

      <main
        className={`board${drag?.active ? ' is-dragging' : ''}`}
        data-testid="funnel-board"
        aria-label="招商漏斗看板"
      >
        {stages.map((stage) => (
          <section
            key={stage.key}
            className={`column${drag?.overStage === stage.key ? ' is-over' : ''}`}
            data-stage-column={stage.key}
            data-testid={`column-${stage.key}`}
          >
            <header className="column-head">
              <span className="column-name">
                {stage.label}
                <em className="column-sla">
                  {stage.sla_days === null ? '无时限' : `${stage.sla_days} 天`}
                </em>
              </span>
              <span className="column-count" data-testid={`column-count-${stage.key}`}>
                {cardsByStage[stage.key]?.length ?? 0}
              </span>
            </header>
            <div className="column-body">
              {(cardsByStage[stage.key] ?? []).map((card) => (
                <OpportunityCard
                  key={card.id}
                  card={card}
                  dragging={drag?.active === true && drag.cardId === card.id}
                  onPointerDown={(event) => startDrag(event, card)}
                  onOpenHistory={() => void openHistory(card)}
                />
              ))}
              {(cardsByStage[stage.key] ?? []).length === 0 ? <div className="column-empty">暂无商机</div> : null}
            </div>
          </section>
        ))}
      </main>

      <footer className="page-foot">
        拖拽推进阶段；回退需填写原因；跳级会被阶段引擎拒绝并回到原列。阶段时限：已联系 3 天 / 预约参观 7 天 /
        方案报价 7 天 / 合同 14 天。
      </footer>

      {drag?.active ? (
        <div className="drag-ghost" data-testid="drag-ghost" style={{ left: drag.x + 14, top: drag.y + 14 }}>
          {draggedCard?.title ?? '拖拽中'}
        </div>
      ) : null}

      {toast ? (
        <div className="toast" data-testid="toast" data-tone={toast.tone} role="status">
          {toast.text}
        </div>
      ) : null}

      <Dialog
        visible={rollback !== null}
        header="回退阶段需要填写原因"
        width={560}
        footer={
          <div className="dialog-footer">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setRollback(null);
                setReasonError('');
              }}
            >
              取消
            </button>
            <button
              type="button"
              className="btn btn-primary"
              data-testid="rollback-save"
              disabled={reason.trim().length === 0 || busy}
              onClick={confirmRollback}
            >
              保存回退
            </button>
          </div>
        }
        onClose={() => {
          setRollback(null);
          setReasonError('');
        }}
      >
        <div data-testid="rollback-dialog">
          <p className="dialog-tip">
            将「{rollback?.card.title}」从「{rollback?.card.stage_name}」回退到「
            {stages.find((stage) => stage.key === rollback?.toStage)?.label}」，回退原因会写入阶段历史。
          </p>
          <Textarea
            value={reason}
            placeholder="例如：客户改期，先回到已联系继续跟进"
            maxlength={200}
            autosize={{ minRows: 3, maxRows: 5 }}
            onChange={(value: string) => {
              setReason(value);
              if (value.trim()) setReasonError('');
            }}
          />
          {reasonError ? (
            <p className="field-error" data-testid="rollback-error">
              {reasonError}
            </p>
          ) : (
            <p className="field-hint">未填写原因时「保存回退」按钮不可用。</p>
          )}
        </div>
      </Dialog>

      <Dialog
        visible={reminderOpen}
        header="阶段超时提醒（收件人：运营主管）"
        width={620}
        footer={
          <div className="dialog-footer">
            <Button variant="outline" data-testid="reminder-scan" onClick={() => void scanReminders()}>
              立即扫描超时
            </Button>
            <Button variant="text" onClick={() => setReminderOpen(false)}>
              关闭
            </Button>
          </div>
        }
        onClose={() => setReminderOpen(false)}
      >
        <div data-testid="reminder-panel">
          {reminders.length === 0 ? (
            <p className="dialog-tip" data-testid="reminder-empty">
              暂无未处理的阶段超时提醒。
            </p>
          ) : (
            <ul className="reminder-list">
              {reminders.map((item) => (
                <li key={item.id} className="reminder-item" data-testid="reminder-item">
                  <div>
                    <strong>{item.opportunity_title}</strong>
                    <p>
                      「{item.stage_label}」阶段已超时 {formatDuration(item.overdue_seconds ?? 0)}，收件人{' '}
                      {item.recipient_name}
                      {item.recipient_name === item.recipient_role ? null : `（${item.recipient_role}）`}
                    </p>
                  </div>
                  <Button
                    size="small"
                    variant="outline"
                    data-testid="reminder-ack"
                    onClick={() => void ackReminder(item)}
                  >
                    标记已处理
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Dialog>

      <HistoryDialog
        visible={historyCard !== null}
        card={historyCard}
        entries={historyEntries}
        loading={historyLoading}
        onClose={() => setHistoryCard(null)}
      />
    </div>
  );
}
