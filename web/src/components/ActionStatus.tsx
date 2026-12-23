import { type Action, useActions } from '../actions';
import type { Runtime } from '../config';
import { External } from './ui';

const SUBJECT: Record<Action['request']['kind'], string> = { claim: 'claim', activate: 'activation', transfer: 'transfer' };

/** Progress and outcome, beside the controls that started it: claims in one place, holder actions in another. */
export function ActionStatus({ runtime, claims }: { runtime: Runtime; claims: boolean }) {
  const { action: current, resume, dismiss } = useActions();
  const action = current && (current.request.kind === 'claim') === claims ? current : null;
  const { name, explorer } = runtime.network;
  return (
    <div className="status-region" role="status">
      {action && (
        <div className={`status ${action.phase}`}>
          {action.phase === 'checking' && <p>Checking the contract and simulating your {SUBJECT[action.request.kind]}…</p>}
          {action.phase === 'wallet' && (
            <p><strong>Confirm in your wallet.</strong> This sends 0 ETH and costs only {name} gas.
              {action.request.kind === 'claim' && ' The mined transaction decides which place you get.'}</p>
          )}
          {action.phase === 'pending' && (action.slow
            ? <p><strong>Still waiting.</strong> No receipt could be read yet for your {SUBJECT[action.request.kind]}. It may still be mined.</p>
            : <p><strong>Transaction sent.</strong> Waiting for {name} to mine it.</p>)}
          {action.phase === 'verifying' && <p><strong>{action.message}.</strong> Verifying its SHA-256 receipt…</p>}
          {action.phase === 'done' && (
            <>
              <p><strong>{action.message}.</strong></p>
              <p>{!action.place ? 'The place’s receipt could not be read yet. Look the place up to check it.'
                : action.place.receipt.matches && action.place.receipt.consistent ? `The place’s SHA-256 receipt is verified at block ${action.place.block}.`
                  : `The place’s SHA-256 receipt could not be verified at block ${action.place.block}. See its details.`}</p>
            </>
          )}
          {action.phase === 'failed' && <p>{action.message}</p>}
          {(action.phase === 'pending' || action.phase === 'verifying' || action.phase === 'done' || action.phase === 'failed') && (
            <div className="row">
              {action.hash && <External href={`${explorer}/tx/${action.hash}`}>View transaction</External>}
              {action.phase === 'pending' && action.slow && <button type="button" className="quiet" onClick={resume}>Check again</button>}
              {(action.phase === 'done' || action.phase === 'failed' || (action.phase === 'pending' && action.slow)) && (
                <button type="button" className="quiet" onClick={dismiss}>{action.phase === 'pending' ? 'Stop waiting' : 'Dismiss'}</button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
