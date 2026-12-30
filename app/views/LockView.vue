<script setup>
import { ref, computed, onMounted } from 'vue'
import { CloudOff, WifiOff, ShieldCheck } from '@lucide/vue'
import { useAppLock } from '../composables/useAppLock.js'
import { useSettings } from '../composables/useSettings.js'
import { accountsEnabled, useAccount, refresh, signIn, signUp, signInWithGoogle } from '../composables/useAccount'
import { beginFirstSignIn, useSync } from '../composables/useSync'
import { readHint } from '../lib/sync/mode'
import { friendly } from '../lib/account/api'
import { Button } from '@/components/ui/button/index.js'
import { Input } from '@/components/ui/input/index.js'
import { Label } from '@/components/ui/label/index.js'
import { Card, CardContent } from '@/components/ui/card/index.js'
import ServiceOwnerNote from '../components/ServiceOwnerNote.vue'

// The screen in front of the app: the device lock, and on the very first start the way in.
//
// Steps:
//   unlock   - a lock is set on this device: enter it (unchanged).
//   checking - first start, accounts on in this build: is the account service reachable? (one session call, at most CHECK_TIMEOUT_MS)
//   welcome  - sign in or create an account, or use Hisaab without one.
//   settingUp- signed in; the account's data is being put on this device (the page reloads into the account).
//   lock     - signed in: set this device's password.
//   device   - set this device's password without an account: accounts off, offline, the service down, or the person's choice.
//
// The device password is the App Lock it always was (useAppLock): kept only on this device, never synced, never sent anywhere (D20).
// The account password is the server's. They are separate on purpose, and the screens say so.
const CHECK_TIMEOUT_MS = 6000

const { state, setPassword, tryUnlock } = useAppLock()
const { settings } = useSettings()
const account = useAccount()
const sync = useSync()
const enabled = accountsEnabled()
const hint = ref(readHint())

function firstStep() {
  if (!state.isFirstRun) return 'unlock'
  if (!enabled) return 'device'
  if (hint.value) return 'lock' // signed in already (back after the reload, or the lock was not set yet): no server needed
  return 'checking'
}
const step = ref(firstStep())
const deviceReason = ref(enabled ? 'chosen' : 'off') // 'off' | 'offline' | 'unavailable' | 'chosen'

async function check() {
  step.value = 'checking'
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    deviceReason.value = 'offline'
    step.value = 'device'
    return
  }
  let timedOut = false
  let timer
  await Promise.race([refresh(), new Promise((resolve) => (timer = setTimeout(() => ((timedOut = true), resolve()), CHECK_TIMEOUT_MS)))])
  clearTimeout(timer)
  if (step.value !== 'checking') return // the person moved on
  if (!timedOut && account.status === 'signedOut') {
    step.value = 'welcome'
    return
  }
  if (!timedOut && account.status === 'signedIn' && account.profile) {
    await afterSignIn() // a session from before (for example back from Google)
    return
  }
  deviceReason.value = !timedOut && account.status === 'offline' ? 'offline' : 'unavailable'
  step.value = 'device'
}
onMounted(() => {
  if (step.value === 'checking') check()
})

function useWithoutAccount() {
  deviceReason.value = 'chosen'
  resetPasswords()
  step.value = 'device'
}

// ---- welcome: sign in / create account
const mode = ref('signIn') // 'signIn' | 'signUp'
const form = ref({ name: '', email: '', password: '' })
const authBusy = ref(false)
const authMessage = ref('')
const authKind = ref('error')
const canSubmit = computed(
  () => form.value.email.trim() && form.value.password && (mode.value === 'signIn' || (form.value.name.trim() && form.value.password.length >= account.features.passwordMin))
)
function setMode(m) {
  mode.value = m
  authMessage.value = ''
}

async function submitAuth() {
  if (!canSubmit.value || authBusy.value) return
  authBusy.value = true
  authMessage.value = ''
  try {
    if (mode.value === 'signIn') {
      await signIn(form.value.email, form.value.password)
    } else {
      const r = await signUp(form.value.name, form.value.email, form.value.password)
      if (r.needsVerification) {
        authKind.value = 'info'
        authMessage.value = 'Account created. Open the message we sent to your email address to confirm it, then sign in here.'
        form.value.password = ''
        mode.value = 'signIn'
        return
      }
    }
    form.value.password = ''
    if (account.status === 'signedIn' && account.profile) await afterSignIn()
    else {
      authKind.value = 'error'
      authMessage.value = 'You are signed in, but your account could not be read just now. Please try again.'
    }
  } catch (e) {
    authKind.value = 'error'
    authMessage.value = friendly(e)
  } finally {
    authBusy.value = false
  }
}

async function google() {
  if (authBusy.value) return
  authBusy.value = true
  authMessage.value = ''
  try {
    await signInWithGoogle() // leaves the page; back here signed in, the check above continues
  } catch (e) {
    authKind.value = 'error'
    authMessage.value = friendly(e)
  } finally {
    authBusy.value = false
  }
}

// The first time this account is used on this device: the same path as the Account page (never merges anything by itself).
async function afterSignIn() {
  const outcome = await beginFirstSignIn(account.profile)
  if (outcome === 'blocked') {
    authKind.value = 'error'
    authMessage.value = sync.message || "This device still holds another account's data. Sign in as that account, or sign out of it first."
    step.value = 'welcome'
    return
  }
  hint.value = readHint()
  resetPasswords()
  // 'reloading' with no open choice: the account's data is in place and the page is reloading into the account; it opens on the lock step.
  // Anything else (the choice is open because this device holds data, or setting up failed and the choice shows why): set the lock now.
  step.value = outcome === 'reloading' && !sync.choice ? 'settingUp' : 'lock'
}

// ---- the device password (device and lock steps) and unlocking
const password = ref('')
const confirmPassword = ref('')
const error = ref('')
const showRecoveryInfo = ref(false)
function resetPasswords() {
  password.value = ''
  confirmPassword.value = ''
  error.value = ''
}

const initials = computed(() => {
  const name = settings.profileName || 'You'
  return name.trim().slice(0, 1).toUpperCase()
})

async function submit() {
  error.value = ''
  if (state.isFirstRun) {
    if (password.value.length < 4) {
      error.value = 'Password must be at least 4 characters'
      return
    }
    if (password.value !== confirmPassword.value) {
      error.value = 'Passwords do not match'
      return
    }
    await setPassword(password.value)
  } else {
    const ok = await tryUnlock(password.value)
    if (!ok) {
      error.value = 'Incorrect password'
      password.value = ''
    }
  }
}

const recoveryText = computed(() => {
  if (!enabled) return "There's no recovery path — Hisaab has no server. Restore from a previous export, or clear site data to start over (this loses anything not backed up)."
  if (hint.value) return `This password is kept only on this device, so nobody can reset it. Your data is safe in your account (${hint.value.email}): clear this site's data, open Hisaab again and sign in.`
  return "This password is kept only on this device, so nobody can reset it. Restore from a previous export, or clear site data to start over (this loses anything not backed up or in an account)."
})
</script>

<template>
  <div class="flex min-h-screen items-center justify-center p-5">
    <Card class="w-full max-w-sm">
      <!-- checking / setting up -->
      <CardContent v-if="step === 'checking' || step === 'settingUp'" class="flex flex-col items-center gap-3 p-8 text-center" role="status" data-testid="first-run-checking">
        <span class="font-display text-2xl">Hisaab</span>
        <span class="h-1 w-24 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span class="block h-full w-1/3 animate-pulse rounded-full bg-primary" /></span>
        <p class="m-0 text-sm text-muted-foreground">{{ step === 'checking' ? 'Getting things ready…' : 'Setting up your account on this device…' }}</p>
      </CardContent>

      <!-- welcome: sign in or create an account -->
      <CardContent v-else-if="step === 'welcome'" class="flex flex-col gap-4 p-8" data-testid="welcome">
        <div class="flex flex-col items-center gap-1 text-center">
          <h1 class="m-0 font-display text-2xl">Hisaab</h1>
          <p class="m-0 text-sm text-muted-foreground">Your expenses, budgets and savings in one place. Works offline.</p>
        </div>

        <div class="grid grid-cols-2 rounded-md border border-border p-0.5" role="group" aria-label="Sign in or create an account">
          <Button :variant="mode === 'signIn' ? 'default' : 'ghost'" size="sm" :aria-pressed="mode === 'signIn'" data-testid="welcome-mode-sign-in" @click="setMode('signIn')">Sign in</Button>
          <Button :variant="mode === 'signUp' ? 'default' : 'ghost'" size="sm" :aria-pressed="mode === 'signUp'" data-testid="welcome-mode-sign-up" @click="setMode('signUp')">Create account</Button>
        </div>

        <form class="flex flex-col gap-3" data-testid="welcome-form" @submit.prevent="submitAuth">
          <div v-if="mode === 'signUp'" class="flex flex-col gap-1.5">
            <Label for="welcome-name">Name</Label>
            <Input id="welcome-name" v-model="form.name" type="text" autocomplete="name" maxlength="80" />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="welcome-email">Email</Label>
            <Input id="welcome-email" v-model="form.email" type="email" autocomplete="email" inputmode="email" />
          </div>
          <div class="flex flex-col gap-1.5">
            <Label for="welcome-password">{{ mode === 'signIn' ? 'Password' : 'Choose a password' }}</Label>
            <Input id="welcome-password" v-model="form.password" type="password" :autocomplete="mode === 'signIn' ? 'current-password' : 'new-password'" maxlength="128" />
            <p v-if="mode === 'signUp'" class="m-0 text-xs text-muted-foreground">At least {{ account.features.passwordMin }} characters.</p>
          </div>
          <p v-if="authMessage" class="m-0 text-sm" :class="authKind === 'error' ? 'text-destructive' : 'text-foreground'" :role="authKind === 'error' ? 'alert' : 'status'" data-testid="welcome-message">{{ authMessage }}</p>
          <Button type="submit" size="lg" class="w-full" :disabled="!canSubmit || authBusy" data-testid="welcome-submit">
            {{ authBusy ? 'Please wait…' : mode === 'signIn' ? 'Sign in' : 'Create account' }}
          </Button>
          <Button v-if="account.features.google" type="button" variant="outline" class="w-full" :disabled="authBusy" data-testid="welcome-google" @click="google">Continue with Google</Button>
        </form>

        <div class="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true"><span class="h-px flex-1 bg-border" />or<span class="h-px flex-1 bg-border" /></div>
        <div class="flex flex-col gap-1.5">
          <Button variant="outline" class="w-full" :disabled="authBusy" data-testid="welcome-guest" @click="useWithoutAccount">Use without an account</Button>
          <p class="m-0 text-center text-xs text-muted-foreground">Everything stays on this device. You can sign in later from the Account page.</p>
        </div>
        <ServiceOwnerNote />
      </CardContent>

      <!-- lock / device / unlock: the device password -->
      <CardContent v-else class="flex flex-col items-center gap-3 p-8 text-center" :data-testid="'lock-' + step">
        <template v-if="step === 'lock'">
          <div class="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground"><ShieldCheck class="h-7 w-7" aria-hidden="true" /></div>
          <h1 class="m-0 font-display text-xl">You're signed in</h1>
          <p class="m-0 text-sm text-muted-foreground">as {{ hint?.email || account.profile?.email }}</p>
          <p class="m-0 text-sm">Now set a password for this device. It opens Hisaab here and is separate from your account password; it never leaves this device.</p>
        </template>
        <template v-else>
          <div class="flex h-18 w-18 items-center justify-center overflow-hidden rounded-full bg-primary text-primary-foreground">
            <img v-if="settings.profileAvatar" :src="settings.profileAvatar" alt="" class="h-full w-full object-cover" />
            <span v-else class="font-display text-2xl">{{ initials }}</span>
          </div>
          <h1 class="font-display text-xl">{{ settings.profileName }}</h1>
          <p class="m-0 text-sm text-muted-foreground">
            {{ state.isFirstRun ? 'Set a password to protect Hisaab' : 'Enter your password to continue' }}
          </p>
          <div v-if="step === 'device' && deviceReason !== 'off'" class="flex w-full items-start gap-2 rounded-md border border-border bg-muted/50 p-3 text-left text-xs" data-testid="device-reason">
            <WifiOff v-if="deviceReason === 'offline'" class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <CloudOff v-else-if="deviceReason === 'unavailable'" class="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span v-if="deviceReason === 'offline'">You are offline, so you cannot sign in right now. Start on this device; you can sign in later from the Account page and choose to upload what you saved here.</span>
            <span v-else-if="deviceReason === 'unavailable'">The account service cannot be reached right now. Start on this device; you can sign in later from the Account page and choose to upload what you saved here.</span>
            <span v-else>Everything stays on this device. You can sign in later from the Account page.</span>
          </div>
        </template>

        <form class="mt-2 flex w-full flex-col gap-3" @submit.prevent="submit">
          <div class="flex flex-col gap-1.5 text-left">
            <Label for="lock-password">{{ step === 'lock' ? 'Device password' : 'Password' }}</Label>
            <Input id="lock-password" v-model="password" type="password" autocomplete="off" autofocus placeholder="••••••••" />
          </div>
          <div v-if="state.isFirstRun" class="flex flex-col gap-1.5 text-left">
            <Label for="lock-confirm">Confirm password</Label>
            <Input id="lock-confirm" v-model="confirmPassword" type="password" autocomplete="off" placeholder="••••••••" />
          </div>
          <p v-if="error" class="m-0 text-sm text-destructive" role="alert">{{ error }}</p>
          <Button type="submit" class="w-full" size="lg" data-testid="lock-submit">
            {{ state.isFirstRun ? 'Set password & continue' : 'Unlock' }}
          </Button>
        </form>

        <div v-if="step === 'device' && deviceReason !== 'off'" class="flex flex-wrap justify-center gap-2">
          <Button v-if="deviceReason === 'chosen'" variant="ghost" size="sm" data-testid="back-to-sign-in" @click="step = 'welcome'">Back to sign in</Button>
          <Button v-else variant="ghost" size="sm" data-testid="try-again" @click="check">Try signing in again</Button>
        </div>

        <template v-if="step === 'unlock'">
          <button type="button" class="mt-2 text-xs text-muted-foreground underline" @click="showRecoveryInfo = !showRecoveryInfo">
            Forgot password?
          </button>
          <p v-if="showRecoveryInfo" class="text-xs leading-relaxed text-muted-foreground">{{ recoveryText }}</p>
        </template>
      </CardContent>
    </Card>
  </div>
</template>
