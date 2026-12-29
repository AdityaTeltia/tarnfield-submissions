'use client';
import { useActionState } from 'react';
import { enterAction } from '@/app/actions';

export function Enter() {
  const [state, act, busy] = useActionState(enterAction, { error: '', email: '' });
  return (
    <form action={act} className="enter">
      <label>Email<input name="email" type="email" autoComplete="username" required defaultValue={state.email} key={state.email} /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required aria-describedby={state.error ? 'wrong' : undefined} /></label>
      {state.error && <p className="problem" role="alert" id="wrong">{state.error}</p>}
      <button className="go" disabled={busy}>{busy ? 'Signing in' : 'Sign in'}</button>
    </form>
  );
}
