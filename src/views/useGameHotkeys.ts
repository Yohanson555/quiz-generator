import { useAppDispatch, useGame, useSession, useStep } from '../session';
import { useHotkeys } from '../hooks';

/** Общие горячие клавиши для экрана и панели ведущего. */
export function useGameHotkeys(extra: Record<string, () => void> = {}) {
  const { actions } = useSession();
  const dispatch = useAppDispatch();
  const { step } = useStep();
  const reveal = useGame((s) => s.reveal);
  const toggleAnswer = () => {
    if (step.kind !== 'question') return;
    dispatch(reveal === 'answer' ? actions.showQuestion() : actions.showAnswer());
  };
  useHotkeys({
    ArrowRight: () => dispatch(actions.next()),
    PageDown: () => dispatch(actions.next()),
    ArrowLeft: () => dispatch(actions.prev()),
    PageUp: () => dispatch(actions.prev()),
    a: toggleAnswer,
    s: () => dispatch(actions.toggleScoreboard()),
    t: () => dispatch(actions.timerToggle()),
    Escape: () => dispatch(actions.setScoreboard(false)),
    ...extra,
  });
}
