import { Dialog } from 'tdesign-react';
import type { HistoryEntry, OppCard } from '../api';
import { formatDateTime, formatDuration } from '../utils/format';

interface Props {
  visible: boolean;
  card: OppCard | null;
  entries: HistoryEntry[];
  loading: boolean;
  onClose: () => void;
}

export function HistoryDialog({ visible, card, entries, loading, onClose }: Props) {
  return (
    <Dialog
      visible={visible}
      header={`阶段历史 · ${card?.title ?? ''}`}
      footer={false}
      width={860}
      onClose={onClose}
    >
      <div data-testid="history-dialog">
        <table className="history-table">
          <thead>
            <tr>
              <th>序号</th>
              <th>前阶段 → 后阶段</th>
              <th>操作人</th>
              <th>流转时间</th>
              <th>停留时长</th>
              <th>回退原因</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => (
              <tr key={entry.id} data-testid="history-row" data-from={entry.from_stage} data-to={entry.to_stage}>
                <td>{index + 1}</td>
                <td>
                  {entry.from_stage_name} → {entry.to_stage_name}
                </td>
                <td>{entry.operator_name}</td>
                <td>{formatDateTime(entry.occurred_at)}</td>
                <td>{formatDuration(entry.dwell_seconds)}</td>
                <td>{entry.reason ?? '—'}</td>
              </tr>
            ))}
            {entries.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty-cell">
                  {loading ? '加载中…' : '暂无阶段历史'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}
