import { describe, expect, it, vi } from 'vitest';
import { CoCart, CoCartError, Response } from '@cocartheadless/sdk';
import {
  createAuthorizeNetGateway,
  createBankTransferGateway,
  createCashOnDeliveryGateway,
  createCheckout,
  createCheckPaymentGateway,
  createGatewayAdapter,
  createPayPalGateway,
  createStripeExpressGateway,
  createStripeGateway,
  createWooPaymentsGateway,
  CheckoutOutcomeUnknownError,
  createTailwindCheckoutTheme,
  createShadcnCheckoutTheme,
} from '../src/index.js';

describe('@cocartheadless/checkout', () => {
  it('installs as a separate package extension and uses preview checkout routes', async () => {
    const client = new CoCart('https://store.com', {
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
    }).use(createCheckout({
      gatewayAdapters: [
        createStripeGateway({
          tokenize: async () => ({ payment_intent_id: 'pi_123' }),
        }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValue({ toObject: () => ({}) } as never);

    await client.checkout.getCheckout();
    expect(requestRaw).toHaveBeenCalledTimes(1);
    const [method, route, params] = requestRaw.mock.calls[0];
    expect(method).toBe('GET');
    expect(route).toBe('cocart/v2/checkout');
    expect(params).toEqual(expect.objectContaining({
      consumer_key: 'ck_test',
      consumer_secret: 'cs_test',
    }));
  });

  it('submits through update + process and includes tokenized payment_data', async () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createStripeGateway({
          tokenize: async () => ({ payment_intent_id: 'pi_123' }),
        }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ updated: true }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    await client.checkout.submit({
      gatewayId: 'stripe',
      update: {
        billing_address: {
          first_name: 'Jane',
          address_1: '1 Main Street',
        },
      },
      process: {
        shipping_method: 'flat_rate:1',
      },
    });

    expect(requestRaw).toHaveBeenCalledTimes(3);
    expect(requestRaw).toHaveBeenNthCalledWith(2,
      'PUT',
      'cocart/v2/checkout',
      expect.any(Object),
      expect.objectContaining({ payment_method: 'stripe' }),
    );
    expect(requestRaw).toHaveBeenNthCalledWith(3,
      'POST',
      'cocart/v2/checkout',
      expect.any(Object),
      expect.objectContaining({
        payment_method: 'stripe',
        payment_data: [
          { key: 'payment_intent_id', value: 'pi_123' },
        ],
      }),
    );
  });

  it('provides themed forms for shadcn or tailwind rendering', () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      defaultTheme: createTailwindCheckoutTheme(),
      shippingSameAsBilling: false,
      gatewayAdapters: [
        createPayPalGateway({
          tokenize: async () => ({ order_id: 'order_123' }),
        }),
      ],
    }));

    const form = client.checkout.createForm({ gatewayId: 'paypal' });
    expect(form.theme.preset).toBe('tailwind');
    expect(form.sections.map((section) => section.id)).toEqual(['contact', 'billing', 'shipping', 'notes', 'payment']);
    expect(createShadcnCheckoutTheme().preset).toBe('shadcn');
  });

  it('ships focused helpers for stripe, woopayments, paypal, and authorizenet', () => {
    const stripe = createStripeGateway({ tokenize: async () => ({ payment_intent_id: 'pi_123' }) });
    const woopayments = createWooPaymentsGateway({ tokenize: async () => ({ payment_intent_id: 'pi_123' }) });
    const paypal = createPayPalGateway({ tokenize: async () => ({ order_id: 'po_123' }) });
    const authorizenet = createAuthorizeNetGateway({ tokenize: async () => ({ 'wc-authorize-net-cim-credit-card-payment-nonce': 'nonce' }) });

    expect(stripe.id).toBe('stripe');
    expect(woopayments.id).toBe('woocommerce_payments');
    expect(paypal.id).toBe('paypal');
    expect(authorizenet.id).toBe('authorize_net_cim_credit_card');
  });

  it('pre-wired stripe gateway tokenizes via createPaymentMethod and sends it as wc-stripe-payment-method, no requires_action retry when payment succeeds outright', async () => {
    const createPaymentMethod = vi.fn().mockResolvedValue({ paymentMethod: { id: 'pm_123' } });
    const confirmCardPayment = vi.fn();
    const confirmCardSetup = vi.fn();
    const mockStripe = { createPaymentMethod, confirmCardPayment, confirmCardSetup, confirmPayment: vi.fn() };
    const mockElements = {};

    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createStripeGateway({ stripe: mockStripe, elements: mockElements }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null, redirect_url: 'https://store.com/order-received/1' } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'stripe' });

    expect(createPaymentMethod).toHaveBeenCalledWith({ elements: mockElements });
    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(confirmCardSetup).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(2);
    expect(requestRaw).toHaveBeenNthCalledWith(2,
      'POST',
      'cocart/v2/checkout',
      expect.any(Object),
      expect.objectContaining({ payment_data: [{ key: 'wc-stripe-payment-method', value: 'pm_123' }] }),
    );
    expect(result.paymentData).toEqual({ 'wc-stripe-payment-method': 'pm_123' });
    expect(result.result.isComplete).toBe(true);
  });

  it('pre-wired stripe gateway calls elements.submit() first and sends the checkout billing address as billing_details', async () => {
    const calls: string[] = [];
    const submit = vi.fn(async () => {
      calls.push('submit');
      return {};
    });
    const createPaymentMethod = vi.fn(async () => {
      calls.push('createPaymentMethod');
      return { paymentMethod: { id: 'pm_123' } };
    });
    const mockStripe = { createPaymentMethod, confirmCardPayment: vi.fn(), confirmCardSetup: vi.fn(), confirmPayment: vi.fn() };
    const mockElements = { submit };

    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [createStripeGateway({ stripe: mockStripe, elements: mockElements })],
    }));
    vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never) // PUT /checkout (update)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    await client.checkout.submit({
      gatewayId: 'stripe',
      hydrateCheckoutState: false,
      update: {
        billing_address: { first_name: 'Jane', last_name: 'Doe', email: 'jane@example.com', phone: '', address_1: '1 Main St', city: 'Paris', postcode: '75001', country: 'FR' },
      },
    });

    expect(calls).toEqual(['submit', 'createPaymentMethod']);
    expect(createPaymentMethod).toHaveBeenCalledWith({
      elements: mockElements,
      params: {
        // Blank fields are sent as null: Stripe requires every field the Payment Element hides.
        billing_details: {
          name: 'Jane Doe',
          email: 'jane@example.com',
          phone: null,
          address: { line1: '1 Main St', line2: null, city: 'Paris', state: null, postal_code: '75001', country: 'FR' },
        },
      },
    });
  });

  it('pre-wired stripe gateway stops before creating a PaymentMethod when elements.submit() reports an error', async () => {
    const createPaymentMethod = vi.fn();
    const mockStripe = { createPaymentMethod, confirmCardPayment: vi.fn(), confirmCardSetup: vi.fn(), confirmPayment: vi.fn() };
    const mockElements = { submit: vi.fn().mockResolvedValue({ error: { message: 'Your card number is incomplete.' } }) };

    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [createStripeGateway({ stripe: mockStripe, elements: mockElements })],
    }));
    const requestRaw = vi.spyOn(client, 'requestRaw');

    await expect(client.checkout.submit({ gatewayId: 'stripe', hydrateCheckoutState: false })).rejects.toThrow('Your card number is incomplete.');
    expect(createPaymentMethod).not.toHaveBeenCalled();
    expect(requestRaw).not.toHaveBeenCalled();
  });

  it('pre-wired stripe gateway resolves requires_action (3D Secure) via confirmCardPayment and retries processCheckout', async () => {
    const createPaymentMethod = vi.fn().mockResolvedValue({ paymentMethod: { id: 'pm_123' } });
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { id: 'pi_confirmed' } });
    const confirmCardSetup = vi.fn();
    const mockStripe = { createPaymentMethod, confirmCardPayment, confirmCardSetup, confirmPayment: vi.fn() };
    const mockElements = {};

    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createStripeGateway({ stripe: mockStripe, elements: mockElements }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'action_required',
            action: { type: 'stripe_confirm_payment', data: { client_secret: 'pi_secret_123', intent_type: 'payment_intent' } },
          },
        }),
      } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null, redirect_url: 'https://store.com/order-received/1' } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'stripe' });

    expect(confirmCardPayment).toHaveBeenCalledWith('pi_secret_123');
    expect(confirmCardSetup).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(3);
    expect(result.result.code).toBe('order_placed');
    expect(result.result.isComplete).toBe(true);
  });

  it('an action_required response with no confirmAction on the gateway is returned as-is for the caller to handle', async () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createPayPalGateway({ tokenize: async () => ({ order_id: 'order_123' }) }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({ object: 'order', result: { code: 'action_required', action: { type: 'some_gateway_action', data: {} } } }),
      } as never);

    const result = await client.checkout.submit({ gatewayId: 'paypal' });

    expect(requestRaw).toHaveBeenCalledTimes(2);
    expect(result.result.code).toBe('action_required');
  });

  it('an order placed on hold with nothing to do is terminal — no confirmAction retry', async () => {
    const confirmAction = vi.fn();
    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createGatewayAdapter({
          id: 'square',
          provider: 'square',
          label: 'Square',
          tokenize: async () => ({ nonce: 'cnon:card-nonce-ok' }),
          confirmAction,
        }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: { code: 'order_placed', action: null, redirect_url: 'https://store.com/order-received/1' },
          status: { code: 'on-hold', label: 'On hold' },
        }),
      } as never);

    const result = await client.checkout.submit({ gatewayId: 'square' });

    expect(confirmAction).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(2);
    expect(result.result.isComplete).toBe(true);
    expect(result.result.orderStatus).toBe('on-hold');
  });

  it('createWooPaymentsGateway sends wcpay-payment-method on the first attempt and confirms via confirmCardPayment on action_required', async () => {
    const createPaymentMethod = vi.fn().mockResolvedValue({ paymentMethod: { id: 'pm_456' } });
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { id: 'pi_confirmed' } });
    const confirmCardSetup = vi.fn();
    const mockStripe = { createPaymentMethod, confirmCardPayment, confirmCardSetup, confirmPayment: vi.fn() };
    const mockElements = {};

    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createWooPaymentsGateway({ stripe: mockStripe, elements: mockElements }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'action_required',
            action: { type: 'wcpay_confirm_payment', data: { client_secret: 'pi_secret_456', intent_type: 'payment_intent' } },
          },
        }),
      } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null, redirect_url: 'https://store.com/order-received/1' } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'woocommerce_payments' });

    expect(createPaymentMethod).toHaveBeenCalledWith({ elements: mockElements });
    expect(confirmCardPayment).toHaveBeenCalledWith('pi_secret_456');
    expect(confirmCardSetup).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(3);
    expect(requestRaw).toHaveBeenNthCalledWith(2,
      'POST',
      'cocart/v2/checkout',
      expect.any(Object),
      expect.objectContaining({
        payment_method: 'woocommerce_payments',
        payment_data: [{ key: 'wcpay-payment-method', value: 'pm_456' }],
      }),
    );
    expect(result.result.code).toBe('order_placed');
  });

  it('createWooPaymentsGateway surfaces a Multibanco voucher (order placed, awaiting payment) without retrying', async () => {
    const createPaymentMethod = vi.fn().mockResolvedValue({ paymentMethod: { id: 'pm_789' } });
    const confirmCardPayment = vi.fn();
    const confirmCardSetup = vi.fn();
    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createWooPaymentsGateway({ stripe: { createPaymentMethod, confirmCardPayment, confirmCardSetup, confirmPayment: vi.fn() }, elements: {} }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'order_placed',
            redirect_url: 'https://store.com/order-received/1',
            action: { type: 'wcpay_multibanco_voucher', data: { entity: '12345', reference: '999888777', voucher_url: 'https://wcpay.test/voucher/1', expires_at: '2026-08-15' } },
          },
        }),
      } as never);

    const result = await client.checkout.submit({ gatewayId: 'woocommerce_payments' });

    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(confirmCardSetup).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(2);
    expect(result.result.isAwaitingPayment).toBe(true);
    expect(result.result.actionType).toBe('wcpay_multibanco_voucher');
    expect(result.result.actionData?.reference).toBe('999888777');
  });

  it('createStripeGateway pays a Cash App order placed on hold in the page, without retrying', async () => {
    const createPaymentMethod = vi.fn().mockResolvedValue({ paymentMethod: { id: 'pm_cashapp' } });
    const confirmCashappPayment = vi.fn().mockResolvedValue({ paymentIntent: { id: 'pi_335', status: 'succeeded' } });
    const confirmCardPayment = vi.fn();
    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createStripeGateway({ stripe: { createPaymentMethod, confirmCardPayment, confirmCardSetup: vi.fn(), confirmPayment: vi.fn(), confirmCashappPayment }, elements: {} }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'order_placed',
            redirect_url: 'https://shop.example.com/order/335?key=wc_order_abc',
            action: { type: 'stripe_wallet_payment', data: { payment_method_type: 'cashapp', client_secret: 'pi_335_secret_abc' } },
          },
          id: 335,
          key: 'wc_order_abc',
        }),
      } as never);

    const result = await client.checkout.submit({ gatewayId: 'stripe' });

    expect(confirmCashappPayment).toHaveBeenCalledWith('pi_335_secret_abc', { return_url: 'https://shop.example.com/order/335?key=wc_order_abc' });
    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(2);
    expect(result.redirectUrl).toBeUndefined();
    expect(result.result.isAwaitingPayment).toBe(true);
  });

  it('createStripeGateway uses confirmCashappSetup for a SetupIntent and the success URL to come back to', async () => {
    const confirmCashappSetup = vi.fn().mockResolvedValue({ setupIntent: { id: 'seti_1', status: 'succeeded' } });
    const confirmCashappPayment = vi.fn();
    const client = new CoCart('https://store.com').use(createCheckout({
      successUrl: 'https://shop.example.com/thanks',
      gatewayAdapters: [
        createStripeGateway({
          tokenize: async () => ({ 'wc-stripe-payment-method': 'pm_cashapp' }),
          stripe: { createPaymentMethod: vi.fn(), confirmCardPayment: vi.fn(), confirmCardSetup: vi.fn(), confirmPayment: vi.fn(), confirmCashappPayment, confirmCashappSetup },
        }),
      ],
    }));

    vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'order_placed',
            redirect_url: 'https://shop.example.com/order/336',
            action: { type: 'stripe_wallet_payment', data: { payment_method_type: 'cashapp', client_secret: 'seti_1_secret_abc' } },
          },
        }),
      } as never);

    await client.checkout.submit({ gatewayId: 'stripe' });

    expect(confirmCashappSetup).toHaveBeenCalledWith('seti_1_secret_abc', { return_url: 'https://shop.example.com/thanks' });
    expect(confirmCashappPayment).not.toHaveBeenCalled();
  });

  it('createStripeGateway shows a Boleto voucher for an order placed on hold', async () => {
    const confirmBoletoPayment = vi.fn().mockResolvedValue({ paymentIntent: { id: 'pi_2', status: 'requires_action' } });
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [
        createStripeGateway({
          tokenize: async () => ({ 'wc-stripe-payment-method': 'pm_boleto' }),
          stripe: { createPaymentMethod: vi.fn(), confirmCardPayment: vi.fn(), confirmCardSetup: vi.fn(), confirmPayment: vi.fn(), confirmBoletoPayment },
        }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'order_placed',
            redirect_url: 'https://shop.example.com/order/337',
            action: { type: 'stripe_voucher_payment', data: { payment_method_type: 'boleto', client_secret: 'pi_2_secret_abc' } },
          },
        }),
      } as never);

    await client.checkout.submit({ gatewayId: 'stripe' });

    expect(confirmBoletoPayment).toHaveBeenCalledWith('pi_2_secret_abc', {});
    expect(requestRaw).toHaveBeenCalledTimes(2);
  });

  it('a Cash App payment the customer doesn\'t finish throws checkout_payment_not_completed with the order', async () => {
    const confirmCashappPayment = vi.fn().mockResolvedValue({
      paymentIntent: { id: 'pi_335', status: 'requires_payment_method', last_payment_error: { message: 'The customer declined this payment.' } },
    });
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [
        createStripeGateway({
          tokenize: async () => ({ 'wc-stripe-payment-method': 'pm_cashapp' }),
          stripe: { createPaymentMethod: vi.fn(), confirmCardPayment: vi.fn(), confirmCardSetup: vi.fn(), confirmPayment: vi.fn(), confirmCashappPayment },
        }),
      ],
    }));

    vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'order_placed',
            redirect_url: 'https://shop.example.com/order/335',
            action: { type: 'stripe_wallet_payment', data: { payment_method_type: 'cashapp', client_secret: 'pi_335_secret_abc' } },
          },
          id: 335,
          key: 'wc_order_abc',
        }),
      } as never);

    const error = await client.checkout.submit({ gatewayId: 'stripe' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CoCartError);
    expect((error as CoCartError).errorCode).toBe('checkout_payment_not_completed');
    expect((error as CoCartError).message).toBe('The customer declined this payment.');
    expect((error as CoCartError).responseData).toEqual({ order_id: 335, order_key: 'wc_order_abc' });
  });

  it('pre-wired paypal gateway calls createOrder and onApprove during tokenize', async () => {
    const createOrder = vi.fn().mockResolvedValue('PAYPAL_ORDER_123');
    const onApprove = vi.fn().mockResolvedValue(undefined);

    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createPayPalGateway({ createOrder, onApprove }),
      ],
    }));

    vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'paypal' });

    expect(createOrder).toHaveBeenCalledTimes(1);
    expect(onApprove).toHaveBeenCalledWith({ orderID: 'PAYPAL_ORDER_123', payerID: undefined });
    expect(result.paymentData).toEqual({ order_id: 'PAYPAL_ORDER_123', payer_id: undefined });
  });

  it('pre-wired authorizenet gateway calls dispatchData and sends the keys the plugin reads', async () => {
    const cardData = { cardNumber: '4111 1111 1111 1111', month: '12', year: '2030', cardCode: '123' };
    const dispatchData = vi.fn().mockResolvedValue({
      opaqueData: { dataDescriptor: 'COMMON.ACCEPT.INAPP.PAYMENT', dataValue: 'nonce_abc' },
    });

    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [
        createAuthorizeNetGateway({
          dispatchData,
          clientKey: 'pub_client_key',
          apiLoginID: 'api_login_id',
          cardData,
        }),
      ],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'authorize_net_cim_credit_card' });

    expect(dispatchData).toHaveBeenCalledWith(
      { clientKey: 'pub_client_key', apiLoginID: 'api_login_id' },
      cardData,
    );
    expect(result.paymentData).toEqual({
      'wc-authorize-net-cim-credit-card-payment-nonce': 'nonce_abc',
      'wc-authorize-net-cim-credit-card-payment-descriptor': 'COMMON.ACCEPT.INAPP.PAYMENT',
      'wc-authorize-net-cim-credit-card-last-four': '1111',
      'wc-authorize-net-cim-credit-card-card-type': 'visa',
      'wc-authorize-net-cim-credit-card-expiry': '12/30',
    });
    // The card number and CVC never go to the store.
    expect(JSON.stringify(requestRaw.mock.calls)).not.toMatch(/4111|123"/);
  });

  it.each([
    ['5555555555554444', 'mastercard'],
    ['2223003122003222', 'mastercard'],
    ['378282246310005', 'amex'],
    ['6011111111111117', 'discover'],
    ['30569309025904', 'dinersclub'],
    ['3530111333300000', 'jcb'],
    ['6759649826438453', 'maestro'],
    ['9999999999999999', ''],
  ])('names the card type of %s as the Authorize.Net plugin does: %s', async (cardNumber, type) => {
    const gateway = createAuthorizeNetGateway({
      dispatchData: async () => ({ opaqueData: { dataDescriptor: 'COMMON.ACCEPT.INAPP.PAYMENT', dataValue: 'nonce' } }),
      clientKey: 'key',
      apiLoginID: 'login',
      cardData: { cardNumber, month: '1', year: '29', cardCode: '123' },
    });

    const data = await gateway.tokenize!({} as never);

    expect(data).toMatchObject({
      'wc-authorize-net-cim-credit-card-card-type': type,
      'wc-authorize-net-cim-credit-card-expiry': '01/29',
    });
  });

  it('throws a typed error when an unregistered gateway is requested', () => {
    const client = new CoCart('https://store.com').use(createCheckout());

    try {
      client.checkout.getGateway('missing');
      expect.unreachable('Expected missing gateway to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(CoCartError);
      expect((error as CoCartError).errorCode).toBe('checkout_gateway_not_registered');
    }
  });

  it('offline gateway factories return adapters with correct id, provider, label, and supports', () => {
    const bacs = createBankTransferGateway();
    const cheque = createCheckPaymentGateway();
    const cod = createCashOnDeliveryGateway();

    expect(bacs.id).toBe('bacs');
    expect(bacs.provider).toBe('bacs');
    expect(bacs.label).toBe('Direct Bank Transfer');
    expect(bacs.supports).toContain('offline');
    expect(bacs.tokenize).toBeUndefined();
    expect(bacs.getFields).toBeUndefined();

    expect(cheque.id).toBe('cheque');
    expect(cheque.provider).toBe('cheque');
    expect(cheque.label).toBe('Check Payment');

    expect(cod.id).toBe('cod');
    expect(cod.provider).toBe('cod');
    expect(cod.label).toBe('Cash on Delivery');
  });

  it('offline gateway factories accept custom label and description', () => {
    const bacs = createBankTransferGateway({ label: 'Wire Transfer', description: 'Pay via bank wire.' });
    expect(bacs.label).toBe('Wire Transfer');
    expect(bacs.description).toBe('Pay via bank wire.');
  });

  it('createForm omits the payment section when needsPayment is false', () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [createBankTransferGateway()],
    }));

    const form = client.checkout.createForm({ gatewayId: 'bacs', needsPayment: false });
    expect(form.sections.map((s) => s.id)).not.toContain('payment');
  });

  it('createForm includes a payment section with no fields for offline gateways', () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [createCashOnDeliveryGateway({ description: 'Pay on delivery.' })],
    }));

    const form = client.checkout.createForm({ gatewayId: 'cod' });
    const paymentSection = form.sections.find((s) => s.id === 'payment');
    expect(paymentSection).toBeDefined();
    expect(paymentSection!.fields).toHaveLength(0);
    expect(paymentSection!.description).toBe('Pay on delivery.');
  });

  it('submit skips tokenize when zeroTotal is true', async () => {
    const tokenize = vi.fn().mockResolvedValue({ payment_intent_id: 'pi_123' });
    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [createStripeGateway({ tokenize })],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'stripe', zeroTotal: true });

    expect(tokenize).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(2);
    expect(result.paymentData).toBeUndefined();
  });

  it('getShippingMethods lists the checkout\'s delivery packages', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const pkg = {
      id: '0',
      name: 'Shipping',
      chosen_rate: 'flat_rate:1',
      rates: [
        { id: 'flat_rate:1', method_id: 'flat_rate', instance_id: 1, label: 'Flat rate', cost: '500', tax: '0' },
        { id: 'free_shipping:1', method_id: 'free_shipping', instance_id: 1, label: 'Free shipping', cost: '0', tax: '0' },
      ],
    };
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValue({
      toObject: () => ({ object: 'checkout', delivery: { needs_shipping: true, packages: [pkg] } }),
    } as never);

    const packages = await client.checkout.getShippingMethods();

    expect(requestRaw).toHaveBeenCalledWith('GET', 'cocart/v2/checkout', {});
    expect(packages).toEqual([pkg]);
  });

  it('getShippingMethods is empty when the cart needs no shipping', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    vi.spyOn(client, 'requestRaw').mockResolvedValue({
      toObject: () => ({ object: 'checkout', delivery: { needs_shipping: false, packages: [] } }),
    } as never);

    expect(await client.checkout.getShippingMethods()).toEqual([]);
  });

  it('createForm with shippingMethods renders a radio field with rate options', () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const rates = [
      { id: 'flat_rate:1', method_id: 'flat_rate', instance_id: 1, label: 'Flat rate', cost: '5.00', tax: '0.00' },
      { id: 'free_shipping:1', method_id: 'free_shipping', instance_id: 1, label: 'Free shipping', cost: '0.00', tax: '0.00' },
    ];

    const form = client.checkout.createForm({ shippingMethods: rates });
    const section = form.sections.find((s) => s.id === 'shipping-methods');

    expect(section).toBeDefined();
    expect(section!.fields).toHaveLength(1);
    expect(section!.fields[0].type).toBe('radio');
    expect(section!.fields[0].options).toHaveLength(2);
    expect(section!.fields[0].options![0].value).toBe('flat_rate:1');
    expect(section!.fields[0].options![1].value).toBe('free_shipping:1');
  });

  it('createForm without shippingMethods omits the shipping-methods section', () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const form = client.checkout.createForm();
    expect(form.sections.map((s) => s.id)).not.toContain('shipping-methods');
  });

  it('applyCoupon applies the coupon through PUT /checkout, returning the checkout with its new totals', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValue({ toObject: () => ({ object: 'checkout', totals: { total: '1620' } }) } as never);

    await client.checkout.applyCoupon('SAVE10');

    expect(requestRaw).toHaveBeenCalledWith('PUT', 'cocart/v2/checkout', {}, { coupon_code: 'SAVE10', coupon_action: 'apply' });
  });

  it('removeCoupon removes the coupon through PUT /checkout', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValue({ toObject: () => ({ object: 'checkout', totals: { total: '1800' } }) } as never);

    await client.checkout.removeCoupon('SAVE10');

    expect(requestRaw).toHaveBeenCalledWith('PUT', 'cocart/v2/checkout', {}, { coupon_code: 'SAVE10', coupon_action: 'remove' });
  });

  it('getOrderSummary maps cart items, coupons, and totals from checkout state', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());

    const lines = [
      { key: 'subtotal', label: 'Subtotal', amount: '20.00', detail: null },
      { key: 'total', label: 'Total', amount: '24.80', detail: null },
    ];
    vi.spyOn(client, 'requestRaw').mockResolvedValue({
      toObject: () => ({
        object: 'checkout',
        items: [
          {
            item_key: 'abc123',
            name: 'Test Product',
            price: '10.00',
            quantity: { value: 2 },
            totals: { subtotal: '20.00' },
          },
        ],
        coupons: [
          { coupon: 'SAVE10', label: 'Save 10%', saving: '2.00', saving_html: '<del>2.00</del>' },
        ],
        totals: {
          subtotal: '20.00',
          discount_total: '2.00',
          shipping_total: '5.00',
          fee_total: '0.00',
          total_tax: '1.80',
          total: '24.80',
        },
        total_lines: lines,
      }),
    } as never);

    const summary = await client.checkout.getOrderSummary();
    expect(summary.lines).toEqual(lines);

    expect(summary.items).toHaveLength(1);
    expect(summary.items[0]).toEqual({ key: 'abc123', name: 'Test Product', price: '10.00', quantity: 2, subtotal: '20.00' });
    expect(summary.coupons).toHaveLength(1);
    expect(summary.coupons[0]).toEqual({ code: 'SAVE10', label: 'Save 10%', saving: '2.00' });
    expect(summary.totals).toEqual({
      subtotal: '20.00',
      discount_total: '2.00',
      shipping_total: '5.00',
      fee_total: '0.00',
      tax_total: '1.80',
      total: '24.80',
    });
  });

  it('createForm with includeSummary: true appends an order-summary section', () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const form = client.checkout.createForm({ includeSummary: true });
    const summarySection = form.sections.find((s) => s.id === 'order-summary');

    expect(summarySection).toBeDefined();
    expect(summarySection!.fields).toHaveLength(0);
    expect(summarySection!.className).toBe(form.theme.orderSummaryClassName);
  });

  it('createForm without includeSummary does not include an order-summary section', () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const form = client.checkout.createForm();
    expect(form.sections.map((s) => s.id)).not.toContain('order-summary');
  });

  it('listExpressGateways returns only adapters with express: true', () => {
    const mockStripe = {
      confirmPayment: vi.fn(),
      createPaymentMethod: vi.fn(),
      confirmCardPayment: vi.fn(),
      confirmCardSetup: vi.fn(),
    };
    const mockElements = {};
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [
        createStripeGateway({ tokenize: async () => ({ payment_intent_id: 'pi_123' }) }),
        createStripeExpressGateway({ stripe: mockStripe, elements: mockElements }),
      ],
    }));

    const express = client.checkout.listExpressGateways();
    expect(express).toHaveLength(1);
    expect(express[0].id).toBe('stripe-express');
  });

  it('listExpressGateways sorts by expressCheckoutPriority ascending', () => {
    const mockStripe = {
      confirmPayment: vi.fn(),
      createPaymentMethod: vi.fn(),
      confirmCardPayment: vi.fn(),
      confirmCardSetup: vi.fn(),
    };
    const mockElements = {};
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [
        createStripeExpressGateway({ stripe: mockStripe, elements: mockElements, expressCheckoutPriority: 50 }),
        { id: 'paypal-express', provider: 'paypal', label: 'PayPal Express', express: true, expressCheckoutPriority: 5 },
      ],
    }));

    const express = client.checkout.listExpressGateways();
    expect(express[0].id).toBe('paypal-express');
    expect(express[1].id).toBe('stripe-express');
  });

  it('createExpressCheckoutBar returns gateways with fields from getExpressFields', () => {
    const mockStripe = {
      confirmPayment: vi.fn(),
      createPaymentMethod: vi.fn(),
      confirmCardPayment: vi.fn(),
      confirmCardSetup: vi.fn(),
    };
    const mockElements = {};
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [
        createStripeExpressGateway({ stripe: mockStripe, elements: mockElements }),
      ],
    }));

    const bar = client.checkout.createExpressCheckoutBar({ layout: 'stack' });
    expect(bar.layout).toBe('stack');
    expect(bar.gateways).toHaveLength(1);
    expect(bar.gateways[0].id).toBe('stripe-express');
    expect(bar.gateways[0].fields).toHaveLength(1);
    expect(bar.gateways[0].fields[0].component).toBe('StripeExpressCheckoutElement');
  });

  it('createExpressCheckoutBar defaults to scroll layout', () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const bar = client.checkout.createExpressCheckoutBar();
    expect(bar.layout).toBe('scroll');
  });

  it('createStripeExpressGateway returns adapter with express: true and express_checkout support', () => {
    const mockStripe = {
      confirmPayment: vi.fn(),
      createPaymentMethod: vi.fn(),
      confirmCardPayment: vi.fn(),
      confirmCardSetup: vi.fn(),
    };
    const mockElements = {};
    const adapter = createStripeExpressGateway({ stripe: mockStripe, elements: mockElements });

    expect(adapter.id).toBe('stripe-express');
    expect(adapter.express).toBe(true);
    expect(adapter.supports).toContain('express_checkout');
    expect(adapter.expressCheckoutPriority).toBe(10);
  });

  it('submit with an offline gateway sends no payment_data and needs only getCheckout + processCheckout', async () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [createBankTransferGateway()],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'bacs' });

    expect(result.paymentData).toBeUndefined();
    expect(requestRaw).toHaveBeenCalledTimes(2);
  });

  it('getCheckoutConfig calls GET cocart/v2/checkout/config', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({ toObject: () => ({ store: { currency: 'USD' } }) } as never);

    await client.checkout.getCheckoutConfig();

    expect(requestRaw).toHaveBeenCalledWith('GET', 'cocart/v2/checkout/config', {});
  });

  it('searchAddresses calls GET cocart/v2/address/search with query params', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({
      toObject: () => ({ suggestions: [], count: 0, provider: { id: 'google_places' }, search_country: 'US', query: '123 Main' }),
    } as never);

    await client.checkout.searchAddresses({ query: '123 Main', country: 'US', type: 'billing' });

    expect(requestRaw).toHaveBeenCalledWith('GET', 'cocart/v2/address/search', {
      query: '123 Main',
      country: 'US',
      type: 'billing',
    });
  });

  it('getAddressDetails calls GET cocart/v2/address/details with address_id and provider', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({
      toObject: () => ({ address: { address_1: '123 Main Street' }, provider: { id: 'google_places' } }),
    } as never);

    await client.checkout.getAddressDetails({ address_id: 'addr_12345', provider: 'google_places' });

    expect(requestRaw).toHaveBeenCalledWith('GET', 'cocart/v2/address/details', {
      address_id: 'addr_12345',
      provider: 'google_places',
    });
  });

  it('getOrderReceived calls GET cocart/v2/order-received/{id} with order_key query param', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({ toObject: () => ({ order_id: 1234 }) } as never);

    await client.checkout.getOrderReceived(1234, 'wc_order_abc123');

    expect(requestRaw).toHaveBeenCalledWith('GET', 'cocart/v2/order-received/1234', {
      order_key: 'wc_order_abc123',
    });
  });

  it('payForOrder calls POST cocart/v2/order-received/{id}/pay with the order key in the body, not the URL', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({
      toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null }, id: 1234 }),
    } as never);

    await client.checkout.payForOrder(1234, 'wc_order_abc123', {
      payment_method: 'stripe',
      payment_data: [{ key: 'paymentMethodID', value: 'pm_1H8x2y2eZvKYlo2C' }],
    });

    expect(requestRaw).toHaveBeenCalledWith(
      'POST',
      'cocart/v2/order-received/1234/pay',
      {},
      {
        payment_method: 'stripe',
        payment_data: [{ key: 'paymentMethodID', value: 'pm_1H8x2y2eZvKYlo2C' }],
        order_key: 'wc_order_abc123',
      },
    );
  });

  it('confirmOrderPayment calls POST cocart/v2/order-received/{id}/confirm with the return params', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({
      toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null }, id: 1234 }),
    } as never);

    await client.checkout.confirmOrderPayment(1234, 'wc_order_abc123', { payment_intent: 'pi_123', redirect_status: 'succeeded' });

    expect(requestRaw).toHaveBeenCalledWith(
      'POST',
      'cocart/v2/order-received/1234/confirm',
      {},
      { order_key: 'wc_order_abc123', return_params: { payment_intent: 'pi_123', redirect_status: 'succeeded' } },
    );
  });

  it('confirmReturn reads the order ID and key from the return URL and forwards every query parameter', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({ toObject: () => ({}) } as never);

    await client.checkout.confirmReturn(
      'https://shop.example.com/order/217?key=wc_order_abc&order_id=217&wc_payment_method=stripe&_wpnonce=n0nce&payment_intent=pi_123&payment_intent_client_secret=pi_123_secret_x&redirect_status=succeeded',
    );

    expect(requestRaw).toHaveBeenCalledWith(
      'POST',
      'cocart/v2/order-received/217/confirm',
      {},
      {
        order_key: 'wc_order_abc',
        return_params: {
          key: 'wc_order_abc',
          order_id: '217',
          wc_payment_method: 'stripe',
          _wpnonce: 'n0nce',
          payment_intent: 'pi_123',
          payment_intent_client_secret: 'pi_123_secret_x',
          redirect_status: 'succeeded',
        },
      },
    );
  });

  it('confirmReturn takes the order ID and key from options when the URL carries them elsewhere', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({ toObject: () => ({}) } as never);

    await client.checkout.confirmReturn('/thank-you?payment_intent=pi_123', { orderId: 55, orderKey: 'wc_order_k' });

    expect(requestRaw).toHaveBeenCalledWith(
      'POST',
      'cocart/v2/order-received/55/confirm',
      {},
      { order_key: 'wc_order_k', return_params: { payment_intent: 'pi_123' } },
    );
  });

  it('confirmReturn rejects a URL with no order ID or key, without calling the API', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw');

    await expect(client.checkout.confirmReturn('https://shop.example.com/order?payment_intent=pi_123')).rejects.toMatchObject({
      errorCode: 'checkout_return_missing_order',
    });
    expect(requestRaw).not.toHaveBeenCalled();
  });

  it('submit returns redirectUrl for an off-site step (Stripe-hosted 3D Secure) without confirming or retrying', async () => {
    const createPaymentMethod = vi.fn().mockResolvedValue({ paymentMethod: { id: 'pm_123' } });
    const confirmCardPayment = vi.fn();
    const mockStripe = { createPaymentMethod, confirmCardPayment, confirmCardSetup: vi.fn(), confirmPayment: vi.fn() };

    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [createStripeGateway({ stripe: mockStripe, elements: {} })],
    }));

    const requestRaw = vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'action_required',
            action: { type: 'gateway_redirect_required', data: { redirect: 'https://hooks.stripe.com/3d_secure_2/hosted?payment_intent=pi_123' } },
          },
          id: 217,
          key: 'wc_order_abc',
        }),
      } as never);

    const result = await client.checkout.submit({ gatewayId: 'stripe' });

    expect(result.redirectUrl).toBe('https://hooks.stripe.com/3d_secure_2/hosted?payment_intent=pi_123');
    expect(confirmCardPayment).not.toHaveBeenCalled();
    expect(requestRaw).toHaveBeenCalledTimes(2);
  });

  it('submit still confirms in-page (no redirectUrl) when action.data carries a client_secret', async () => {
    const confirmCardPayment = vi.fn().mockResolvedValue({ paymentIntent: { id: 'pi_1' } });
    const mockStripe = {
      createPaymentMethod: vi.fn().mockResolvedValue({ paymentMethod: { id: 'pm_123' } }),
      confirmCardPayment,
      confirmCardSetup: vi.fn(),
      confirmPayment: vi.fn(),
    };

    const client = new CoCart('https://store.com').use(createCheckout({
      consumerKey: 'ck_test',
      consumerSecret: 'cs_test',
      gatewayAdapters: [createStripeGateway({ stripe: mockStripe, elements: {} })],
    }));

    vi.spyOn(client, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({}) } as never)
      .mockResolvedValueOnce({
        toObject: () => ({
          object: 'order',
          result: {
            code: 'action_required',
            action: { type: 'stripe_confirm_payment', data: { client_secret: 'pi_1_secret', intent_type: 'payment_intent', redirect: 'https://example.com/ignored' } },
          },
        }),
      } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    const result = await client.checkout.submit({ gatewayId: 'stripe' });

    expect(result.redirectUrl).toBeUndefined();
    expect(confirmCardPayment).toHaveBeenCalledWith('pi_1_secret');
  });

  it('address/order-received routes use a custom apiBase derived from a custom routeBase', async () => {
    const client = new CoCart('https://store.com').use(createCheckout({ routeBase: 'custom/v3/checkout' }));
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValueOnce({ toObject: () => ({}) } as never);

    await client.checkout.getOrderReceived(1, 'key');

    expect(requestRaw).toHaveBeenCalledWith('GET', 'custom/v3/order-received/1', { order_key: 'key' });
  });

  it('hides billing name fields when active gateway is express', () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [
        createStripeExpressGateway({ stripe: {} as never, elements: {} as never }),
      ],
    }));

    const form = client.checkout.createForm({ gatewayId: 'stripe-express' });
    const billing = form.sections.find((s) => s.id === 'billing')!;
    const firstName = billing.fields.find((f) => f.name === 'billing_address.first_name')!;
    const lastName = billing.fields.find((f) => f.name === 'billing_address.last_name')!;
    const address = billing.fields.find((f) => f.name === 'billing_address.address_1')!;

    expect(firstName.hidden).toBe(true);
    expect(lastName.hidden).toBe(true);
    expect(address.hidden).toBeUndefined();
  });

  it('does not hide billing name fields for non-express gateways', () => {
    const client = new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [
        createStripeGateway({ tokenize: async () => ({ payment_intent_id: 'pi_123' }) }),
      ],
    }));

    const form = client.checkout.createForm({ gatewayId: 'stripe' });
    const billing = form.sections.find((s) => s.id === 'billing')!;
    const firstName = billing.fields.find((f) => f.name === 'billing_address.first_name')!;
    const lastName = billing.fields.find((f) => f.name === 'billing_address.last_name')!;

    expect(firstName.hidden).toBeUndefined();
    expect(lastName.hidden).toBeUndefined();
  });
});

describe('placeOrder() when the answer is lost', () => {
  const order = { payment_method: 'cod', billing_address: { email: 'jane@example.com' } };

  it('sends a new random checkout_id with each order', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValue(
      new Response(200, new Headers(), JSON.stringify({ object: 'order', result: { code: 'order_placed', action: null }, id: 1 })),
    );

    await client.checkout.placeOrder(order);
    await client.checkout.placeOrder(order);

    const first = (requestRaw.mock.calls[0][3] as Record<string, unknown>).checkout_id as string;
    const second = (requestRaw.mock.calls[1][3] as Record<string, unknown>).checkout_id as string;
    expect(first).toMatch(/^chk_[0-9a-f]{32}$/);
    expect(second).toMatch(/^chk_[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
  });

  it('sends the checkout_id it is given', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValue(
      new Response(200, new Headers(), JSON.stringify({ object: 'order', result: { code: 'order_placed', action: null }, id: 1 })),
    );

    await client.checkout.placeOrder({ ...order, checkout_id: 'chk_mine_00000000001' });

    expect((requestRaw.mock.calls[0][3] as Record<string, unknown>).checkout_id).toBe('chk_mine_00000000001');
  });

  it.each([
    ['a timeout', new CoCartError('Request timed out.', 0, 'request_timeout')],
    ['a dropped connection', new CoCartError('fetch failed', 0, 'network_error')],
    ['a proxy that gave up', new CoCartError('Gateway Timeout', 504, null)],
  ])('throws CheckoutOutcomeUnknownError with the checkout_id after %s', async (_case, cause) => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockRejectedValue(cause);

    const error = await client.checkout.placeOrder(order).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CheckoutOutcomeUnknownError);
    expect(error).toBeInstanceOf(CoCartError);
    expect((error as CheckoutOutcomeUnknownError).checkoutId).toBe((requestRaw.mock.calls[0][3] as Record<string, unknown>).checkout_id);
    expect((error as CoCartError).errorCode).toBe(cause.errorCode);
    expect((error as CoCartError).httpCode).toBe(cause.httpCode);
  });

  it('throws CheckoutOutcomeUnknownError when another request is still taking payment for the cart (409 cocart_payment_in_progress)', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    vi.spyOn(client, 'requestRaw').mockRejectedValue(new CoCartError('This order is already being placed.', 409, 'cocart_payment_in_progress'));

    const error = await client.checkout.placeOrder({ ...order, checkout_id: 'chk_mine_00000000001' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CheckoutOutcomeUnknownError);
    expect((error as CheckoutOutcomeUnknownError).checkoutId).toBe('chk_mine_00000000001');
    expect((error as CoCartError).errorCode).toBe('cocart_payment_in_progress');
  });

  it('refuses a checkout_id CoCart Plus would not accept, before sending anything', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw');

    await expect(client.checkout.placeOrder({ ...order, checkout_id: 'bad id!' })).rejects.toMatchObject({ errorCode: 'checkout_invalid_checkout_id' });
    expect(requestRaw).not.toHaveBeenCalled();
  });

  it('keeps an error the store answered with as it is', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    vi.spyOn(client, 'requestRaw').mockRejectedValue(new CoCartError('Cannot checkout with empty cart.', 409, 'cocart_cart_empty'));

    const error = await client.checkout.placeOrder(order).catch((e: unknown) => e);

    expect(error).not.toBeInstanceOf(CheckoutOutcomeUnknownError);
    expect((error as CoCartError).errorCode).toBe('cocart_cart_empty');
  });

  it('asks GET /checkout/status with the checkout_id', async () => {
    const client = new CoCart('https://store.com').use(createCheckout());
    const requestRaw = vi.spyOn(client, 'requestRaw').mockResolvedValue(
      new Response(200, new Headers(), JSON.stringify({
        object: 'checkout_status',
        checkout_id: 'chk_mine_00000000001',
        result: { code: 'in_progress', message: 'Your order is still being placed. Check again shortly.' },
        order: null,
      })),
    );

    const status = await client.checkout.getCheckoutStatus('chk_mine_00000000001');

    expect(requestRaw).toHaveBeenCalledWith('GET', 'cocart/v2/checkout/status', expect.objectContaining({ checkout_id: 'chk_mine_00000000001' }));
    expect(status).toEqual({
      checkoutId: 'chk_mine_00000000001',
      code: 'in_progress',
      message: 'Your order is still being placed. Check again shortly.',
      orderId: null,
      orderKey: null,
      orderNumber: null,
      orderStatus: null,
    });
  });
});

describe('submit() and a total that changed', () => {
  function client() {
    return new CoCart('https://store.com').use(createCheckout({
      gatewayAdapters: [createBankTransferGateway()],
    }));
  }

  it('refuses to take payment when the checkout total changed since it was shown, with the new checkout to show', async () => {
    const cocart = client();
    const requestRaw = vi.spyOn(cocart, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2300' } }) } as never) // shown
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2500' } }) } as never); // submit's own read

    await cocart.checkout.getCheckout();
    const error = (await cocart.checkout.submit({ gatewayId: 'bacs' }).catch((e: unknown) => e)) as CoCartError;

    expect(error.errorCode).toBe('cocart_checkout_total_mismatch');
    expect(error.httpCode).toBe(409);
    expect((error.responseData.data as { checkout: { totals: { total: string } } }).checkout.totals.total).toBe('2500');
    expect(requestRaw).toHaveBeenCalledTimes(2); // never POST /checkout
  });

  it('refuses when its own update changes the total (e.g. a shipping method chosen at submit)', async () => {
    const cocart = client();
    const requestRaw = vi.spyOn(cocart, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2300' } }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2300' } }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2900' } }) } as never);

    await cocart.checkout.getCheckout();
    await expect(cocart.checkout.submit({ gatewayId: 'bacs', update: { shipping_method: 'express:1' } })).rejects.toMatchObject({ errorCode: 'cocart_checkout_total_mismatch' });
    expect(requestRaw).toHaveBeenCalledTimes(3);
  });

  it('places the order once the new total has been shown', async () => {
    const cocart = client();
    vi.spyOn(cocart, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2300' } }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2500' } }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2500' } }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    await cocart.checkout.getCheckout();
    await cocart.checkout.submit({ gatewayId: 'bacs' }).catch(() => undefined);
    const result = await cocart.checkout.submit({ gatewayId: 'bacs' });

    expect(result.result.isComplete).toBe(true);
  });

  it('places the order when the total is the one shown', async () => {
    const cocart = client();
    vi.spyOn(cocart, 'requestRaw')
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2300' } }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'checkout', totals: { total: '2300' } }) } as never)
      .mockResolvedValueOnce({ toObject: () => ({ object: 'order', result: { code: 'order_placed', action: null } }) } as never);

    await cocart.checkout.getCheckout();
    const result = await cocart.checkout.submit({ gatewayId: 'bacs' });

    expect(result.result.code).toBe('order_placed');
  });
});
