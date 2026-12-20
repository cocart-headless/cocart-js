import type { CheckoutFieldType, CheckoutTheme } from '@cocartheadless/checkout';
import { createModernCheckoutTheme, createTailwindCheckoutTheme, MODERN_VARIABLES, TAILWIND_VARIABLES, SHADCN_VARIABLES, MODERN_VARIABLES_DARK, TAILWIND_VARIABLES_DARK, SHADCN_VARIABLES_DARK } from '@cocartheadless/checkout';
import type { CheckoutThemeVariables } from '@cocartheadless/checkout';

export interface GatewayConfig {
  id: string;
  enabled: boolean;
  label: string;
  description: string;
  isExpress: boolean;
  isOffline: boolean;
}

export interface FieldConfig {
  name: string;
  label: string;
  type: CheckoutFieldType;
  required: boolean;
  hidden: boolean;
  autoComplete?: string;
  placeholder?: string;
  defaultValue?: string | boolean;
}

export interface BuilderState {
  containerLayout: 'two-column' | 'stacked';
  paymentLayout: 'radio' | 'tabs' | 'accordion';
  collectShippingAddress: boolean;
  shippingSameAsBilling: boolean;
  includeNotes: boolean;
  includeTerms: boolean;
  includeOrderSummary: boolean;
  mobileOrderSummaryDrawer: boolean;
  showOrderLineItems: boolean;
  showDiscountCode: boolean;
  showOrderTotals: boolean;
  successUrl: string;
  returnUrl: string;
  fields: {
    contact: FieldConfig[];
    billing: FieldConfig[];
    shipping: FieldConfig[];
    notes: FieldConfig[];
  };
  themePreset: 'modern' | 'tailwind' | 'shadcn' | 'custom';
  themeClassesEdited: boolean;
  theme: CheckoutTheme;
  customCss: string;
  gateways: GatewayConfig[];
  defaultGateway: string;
  previewViewport: 'desktop' | 'mobile';
  colorScheme: 'light' | 'dark' | 'system';
  daisyTheme: string;
  activeTab: 'data' | 'appearance' | 'payments';
  isLoggedIn: boolean;
  topBarStoreName: string;
  topBarLogoUrl: string;
  topBarBgColor: string;
}

export const GATEWAY_CATALOG: GatewayConfig[] = [
  { id: 'stripe-express', label: 'Stripe Express',        description: 'Apple Pay, Google Pay & Link via Stripe',   isExpress: true,  isOffline: false, enabled: true },
  { id: 'stripe',         label: 'Stripe',                description: 'Card payments via Stripe Elements',         isExpress: false, isOffline: false, enabled: false },
  { id: 'paypal',         label: 'PayPal',                description: 'Smart Buttons & redirectless checkout',     isExpress: false, isOffline: false, enabled: false },
  { id: 'authorize_net_cim_credit_card', label: 'Authorize.Net',         description: 'Accept.js card tokenization',               isExpress: false, isOffline: false, enabled: false },
  { id: 'bacs',           label: 'Direct Bank Transfer',  description: 'Make your payment directly into our bank account. Please use your Order ID as the payment reference. Your order will not be shipped until the funds have cleared in our account.',           isExpress: false, isOffline: true,  enabled: false },
  { id: 'cheque',         label: 'Check Payment',         description: 'Please send a check to Store Name, Store Street, Store Town, Store State / County, Store Postcode.',     isExpress: false, isOffline: true,  enabled: false },
  { id: 'cod',            label: 'Cash on Delivery',      description: 'Pay with cash upon delivery.',               isExpress: false, isOffline: true,  enabled: true },
];

const DEFAULT_TAILWIND_THEME = createTailwindCheckoutTheme({ variables: { ...TAILWIND_VARIABLES } });
const DEFAULT_MODERN_THEME   = createModernCheckoutTheme({ variables: { ...MODERN_VARIABLES } });

function defaultState(): BuilderState {
  return {
    containerLayout: 'two-column',
    paymentLayout: 'radio',
    collectShippingAddress: true,
    shippingSameAsBilling: false,
    includeNotes: false,
    includeTerms: false,
    includeOrderSummary: true,
    mobileOrderSummaryDrawer: true,
    showOrderLineItems: true,
    showDiscountCode: true,
    showOrderTotals: true,
    successUrl: '',
    returnUrl: '',
    fields: {
      contact: [
        { name: 'billing_address.email', label: 'Email address', type: 'email', required: true,  hidden: false, autoComplete: 'email',  placeholder: 'customer@example.com' },
        { name: 'billing_address.phone', label: 'Phone number',  type: 'tel',   required: false, hidden: false, autoComplete: 'tel',    placeholder: '402-588-1001' },
      ],
      billing: [
        { name: 'billing_address.country',    label: 'Country/Region',  type: 'select', required: true,  hidden: false, autoComplete: 'country-name',    defaultValue: 'US' },
        { name: 'billing_address.first_name', label: 'First name',      type: 'text',   required: true,  hidden: false, autoComplete: 'given-name' },
        { name: 'billing_address.last_name',  label: 'Last name',       type: 'text',   required: true,  hidden: false, autoComplete: 'family-name' },
        { name: 'billing_address.address_1',  label: 'Address line 1',  type: 'text',   required: true,  hidden: false, autoComplete: 'address-line1',   placeholder: '136 Commerce Boulevard' },
        { name: 'billing_address.address_2',  label: 'Address line 2',  type: 'text',   required: false, hidden: false, autoComplete: 'address-line2' },
        { name: 'billing_address.city',       label: 'City',            type: 'text',   required: true,  hidden: false, autoComplete: 'address-level2',  placeholder: 'Garland' },
        { name: 'billing_address.state',      label: 'State / Province',type: 'text',   required: false, hidden: false, autoComplete: 'address-level1',  placeholder: 'NE' },
        { name: 'billing_address.postcode',   label: 'Postal code',     type: 'text',   required: true,  hidden: false, autoComplete: 'postal-code',     placeholder: '68360' },
      ],
      shipping: [
        { name: 'shipping_address.country',    label: 'Country/Region',  type: 'select', required: true,  hidden: false, autoComplete: 'shipping country-name',    defaultValue: 'US' },
        { name: 'shipping_address.first_name', label: 'First name',      type: 'text',   required: true,  hidden: false, autoComplete: 'shipping given-name' },
        { name: 'shipping_address.last_name',  label: 'Last name',       type: 'text',   required: true,  hidden: false, autoComplete: 'shipping family-name' },
        { name: 'shipping_address.address_1',  label: 'Address line 1',  type: 'text',   required: true,  hidden: false, autoComplete: 'shipping address-line1',   placeholder: '136 Commerce Boulevard' },
        { name: 'shipping_address.address_2',  label: 'Address line 2',  type: 'text',   required: false, hidden: false, autoComplete: 'shipping address-line2' },
        { name: 'shipping_address.city',       label: 'City',            type: 'text',   required: true,  hidden: false, autoComplete: 'shipping address-level2',  placeholder: 'Garland' },
        { name: 'shipping_address.state',      label: 'State / Province',type: 'text',   required: false, hidden: false, autoComplete: 'shipping address-level1',  placeholder: 'NE' },
        { name: 'shipping_address.postcode',   label: 'Postal code',     type: 'text',   required: true,  hidden: false, autoComplete: 'shipping postal-code',     placeholder: '68360' },
      ],
      notes: [
        { name: 'customer_note', label: 'Order notes', type: 'textarea', required: false, hidden: false, placeholder: 'Delivery instructions or special notes' },
      ],
    },
    themePreset: 'modern',
    themeClassesEdited: false,
    theme: DEFAULT_MODERN_THEME,
    customCss: '',
    gateways: GATEWAY_CATALOG.map(g => ({ ...g })),
    defaultGateway: '',
    previewViewport: 'desktop',
    colorScheme: 'light',
    daisyTheme: 'light',
    activeTab: 'data',
    isLoggedIn: true,
    topBarStoreName: 'CoCart Checkout',
    topBarLogoUrl: '',
    topBarBgColor: '#000000',
  };
}

const STORAGE_KEY = 'cocart-checkout-builder-state';
const TTL_MS = 24 * 60 * 60 * 1000;

type PersistedState = Omit<BuilderState, 'theme'>;

function saveState(state: BuilderState): void {
  try {
    const { theme: _theme, ...rest } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ts: Date.now(), state: rest }));
  } catch { /* quota exceeded or SSR */ }
}

function loadPersistedState(): Partial<PersistedState> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts: number; state: Partial<PersistedState> };
    if (Date.now() - parsed.ts > TTL_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed.state;
  } catch { return null; }
}

function buildThemeFromState(state: BuilderState): BuilderState {
  if (state.themePreset === 'tailwind') {
    return { ...state, theme: createTailwindCheckoutTheme({ variables: { ...TAILWIND_VARIABLES } }) };
  }
  if (state.themePreset === 'modern') {
    return { ...state, theme: createModernCheckoutTheme({ variables: { ...MODERN_VARIABLES } }) };
  }
  return state;
}

function initialState(): BuilderState {
  const base = defaultState();
  const saved = loadPersistedState();
  if (!saved) return base;
  const merged: BuilderState = { ...base, ...saved, theme: base.theme };
  return buildThemeFromState(merged);
}

type Listener = (state: BuilderState) => void;

class StateStore {
  private state: BuilderState = initialState();
  private listeners: Set<Listener> = new Set();

  get(): BuilderState {
    return this.state;
  }

  update(patch: Partial<BuilderState>): void {
    this.state = { ...this.state, ...patch };
    saveState(this.state);
    this.notify();
  }

  reset(): void {
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
    this.state = defaultState();
    this.notify();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.listeners.forEach(fn => fn(this.state));
  }
}

export const store = new StateStore();
export { DEFAULT_TAILWIND_THEME, DEFAULT_MODERN_THEME };
export { MODERN_VARIABLES, TAILWIND_VARIABLES, SHADCN_VARIABLES, MODERN_VARIABLES_DARK, TAILWIND_VARIABLES_DARK, SHADCN_VARIABLES_DARK };
export type { CheckoutThemeVariables };
