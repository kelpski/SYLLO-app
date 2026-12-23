-- Billing customers are server-written; entitlements from several providers combine (any active wins).
begin;

select tests.create_user(tests.alice(), 'alice@example.test');
select tests.create_user(tests.bob(), 'bob@example.test');
insert into public.billing_customers (user_id, provider, provider_customer_id) values (tests.alice(), 'stripe', 'cus_alice');
insert into public.billing_customers (user_id, provider, provider_customer_id) values (tests.bob(), 'stripe', 'cus_bob');
-- an expired Stripe grant and an active RevenueCat grant: alice is still Pro
insert into public.subscription_entitlements (user_id, entitlement, source, expires_at)
  values (tests.alice(), 'pro', 'stripe', now() - interval '1 day'),
         (tests.alice(), 'pro', 'revenuecat', now() + interval '20 days');
-- bob's grace period is over
insert into public.subscription_entitlements (user_id, entitlement, source, expires_at)
  values (tests.bob(), 'pro', 'stripe', now() - interval '1 minute');

do $$
begin
  assert exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'provider_event_at'),
    'subscriptions.provider_event_at exists';
  perform tests.assert_fails(
    'insert into public.billing_customers (user_id, provider, provider_customer_id) values (''a11ce000-0000-4000-8000-000000000001'', ''stripe'', ''cus_dup'')',
    '23505', 'one customer per provider per user');
  perform tests.assert_fails(
    'insert into public.billing_customers (user_id, provider, provider_customer_id) values (''b0b00000-0000-4000-8000-000000000002'', ''revenuecat'', ''cus_alice'') ; insert into public.billing_customers (user_id, provider, provider_customer_id) values (''b0b00000-0000-4000-8000-000000000002'', ''stripe'', ''cus_alice'')',
    '23505', 'a customer id belongs to one user');
end;
$$;

select tests.authenticate_as(tests.alice());
do $$
begin
  assert (select count(*) from public.billing_customers) = 1, 'alice sees only her customer';
  assert public.has_entitlement('pro'), 'active RevenueCat grant keeps alice Pro despite expired Stripe grant';
  perform tests.assert_fails('insert into public.billing_customers (user_id, provider, provider_customer_id) values (auth.uid(), ''manual'', ''x'')',
    '42501', 'client cannot create a customer');
  perform tests.assert_fails('update public.billing_customers set provider_customer_id = ''cus_bob''', '42501', 'client cannot repoint customer');
  perform tests.assert_fails('delete from public.billing_customers', '42501', 'client cannot delete customer');
end;
$$;

select tests.authenticate_as(tests.bob());
do $$
begin
  assert not public.has_entitlement('pro'), 'expired grace period means not Pro';
end;
$$;

select tests.reset_auth();
rollback;
