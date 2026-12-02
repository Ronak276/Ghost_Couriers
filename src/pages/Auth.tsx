import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { LuArrowLeft, LuEye, LuEyeOff, LuGhost, LuMail, LuLockKeyhole, LuUserRound } from 'react-icons/lu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useDelivery } from '@/features/cart/store'
import { isSupabaseConfigured, supabase } from '@/lib/supabase'

export function Auth() {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const { finishOnboarding } = useDelivery()
  const navigate = useNavigate()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!supabase) {
      setError('Account access is not connected yet. You can continue as a guest, or try again once sign in is enabled.')
      return
    }
    setBusy(true)
    try {
      if (mode === 'signup') {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: `${window.location.origin}${window.location.pathname}#/customer`,
          },
        })
        if (authError) throw authError
        if (!data.session) {
          setMessage('Check your inbox for a confirmation link to finish creating your account.')
          return
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password })
        if (authError) throw authError
      }
      finishOnboarding()
      navigate('/customer', { replace: true })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="auth-page">
    <div className="auth-topbar"><Button variant="ghost" size="icon" aria-label="Back to welcome" onClick={() => navigate('/welcome')}><LuArrowLeft /></Button><span className="auth-brand"><span><LuGhost /></span>Ghost<span>Couriers</span></span><span className="auth-top-spacer" /></div>
    <section className="auth-card" aria-labelledby="auth-title">
      <div className="auth-emblem"><LuGhost /></div>
      <p className="eyebrow"><span /> YOUR NEIGHBORHOOD, DELIVERED</p>
      <h1 id="auth-title">{mode === 'login' ? 'Welcome back.' : 'Come on in.'}</h1>
      <p className="auth-intro">{mode === 'login' ? 'Sign in for the local favorites you love.' : 'Create an account and make your next meal a good one.'}</p>
      <div className="auth-tabs" role="tablist" aria-label="Account access">
        <button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => { setMode('login'); setError(''); setMessage('') }}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => { setMode('signup'); setError(''); setMessage('') }}>Create account</button>
      </div>
      <form className="auth-form" onSubmit={submit}>
        {mode === 'signup' && <label>Your name<div className="auth-input-wrap"><LuUserRound /><Input autoComplete="name" placeholder="Alex Morgan" value={name} onChange={event => setName(event.target.value)} required /></div></label>}
        <label>Email address<div className="auth-input-wrap"><LuMail /><Input type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={event => setEmail(event.target.value)} required /></div></label>
        <label>Password<div className="auth-input-wrap"><LuLockKeyhole /><Input type={showPassword ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="At least 6 characters" minLength={6} value={password} onChange={event => setPassword(event.target.value)} required /><button className="auth-password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? <LuEyeOff /> : <LuEye />}</button></div></label>
        {error && <p className="auth-feedback error-text" role="alert">{error}</p>}{message && <p className="auth-feedback" role="status">{message}</p>}
        <Button className="wide auth-submit" type="submit" disabled={busy}>{busy ? 'One moment…' : mode === 'login' ? 'Sign in' : 'Create account'}</Button>
      </form>
      <p className="auth-legal">By continuing, you agree to our <a href="#terms">Terms</a> and <a href="#privacy">Privacy Policy</a>.</p>
    </section>
    <button className="auth-guest" type="button" onClick={() => { finishOnboarding(); navigate('/customer', { replace: true }) }}>Explore first <span>Continue as guest</span></button>
    {!isSupabaseConfigured && <p className="auth-config-note">Sign in is being set up. Guest browsing is ready.</p>}
  </main>
}
