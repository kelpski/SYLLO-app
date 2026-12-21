-- Billing state, AI usage/logs, audit/sync logs and history are server-written only.
begin;

select tests.create_user(tests.alice(), 'alice@example.test');
insert into public.subscriptions (user_id, provider, provider_subscription_id, status, current_period_end)
  values (tests.alice(), 'stripe', 'sub_alice', 'active', now() + interval '30 days');
insert into public.subscription_entitlements (user_id, entitlement, source, expires_at)
  values (tests.alice(), 'pro', 'stripe', now() + interval '30 days');
insert into public.ai_usage (user_id, usage_date, kind, request_count) values (tests.alice(), current_date, 'chat_message', 2);
insert into public.ai_conversations (user_id, title) values (tests.alice(), 'Chat');

select tests.authenticate_as(tests.alice());

do $$
declare alice uuid := tests.alice();
begin
  -- can read own billing state
  assert (select count(*) from public.subscriptions) = 1, 'owner reads subscription';
  assert (select count(*) from public.subscription_entitlements) = 1, 'owner reads entitlement';
  assert public.has_entitlement('pro'), 'has_entitlement(pro)';
  assert not public.has_entitlement('family'), 'no family entitlement';

  -- …but never write it
  perform tests.assert_fails(format(
    'insert into public.subscriptions (user_id, provider, provider_subscription_id, status) values (%L, ''manual'', ''free_pro'', ''active'')', alice),
    '42501', 'client inserts subscription');
  perform tests.assert_fails('update public.subscriptions set status = ''active'', current_period_end = now() + interval ''10 years''',
    '42501', 'client extends subscription');
  perform tests.assert_fails('delete from public.subscriptions', '42501', 'client deletes subscription');
  perform tests.assert_fails(format(
    'insert into public.subscription_entitlements (user_id, entitlement, source) values (%L, ''family'', ''manual'')', alice),
    '42501', 'client grants entitlement');
  perform tests.assert_fails('update public.subscription_entitlements set expires_at = null', '42501', 'client extends entitlement');

  -- AI usage counters and action logs
  perform tests.assert_fails('update public.ai_usage set request_count = 0', '42501', 'client resets AI quota');
  perform tests.assert_fails('delete from public.ai_usage', '42501', 'client deletes AI quota');
  perform tests.assert_fails(format('select public.increment_ai_usage(%L, ''chat_message'', current_date)', alice),
    '42501', 'client calls increment_ai_usage');
  perform tests.assert_fails(format(
    'insert into public.ai_action_logs (user_id, tool_name, status) values (%L, ''delete_tasks'', ''confirmed'')', alice),
    '42501', 'client forges confirmed AI action');
  perform tests.assert_fails(format(
    'insert into public.ai_messages (user_id, conversation_id, role, content) select %L, id, ''assistant'', ''forged'' from public.ai_conversations', alice),
    '42501', 'client forges assistant message');

  -- logs
  perform tests.assert_fails(format('insert into public.audit_logs (user_id, action) values (%L, ''x'')', alice), '42501', 'audit insert');
  perform tests.assert_fails(format('insert into public.sync_logs (user_id) values (%L)', alice), '42501', 'sync log insert');
  perform tests.assert_fails('select count(*) from public.billing_events', '42501', 'billing_events unreadable');
  perform tests.assert_fails(format(
    'insert into public.billing_events (provider, provider_event_id, event_type) values (''stripe'', ''evt_1'', ''x'')'),
    '42501', 'billing_events insert');
  perform tests.assert_fails(format(
    'insert into public.task_history (user_id, task_id, action) select %L, id, ''created'' from public.tasks limit 1', alice),
    '42501', 'task_history insert');
  perform tests.assert_fails(format(
    'insert into public.school_connections (user_id, provider, status) values (%L, ''eklase'', ''active'')', alice),
    '42501', 'client fakes school connection');
  perform tests.assert_fails('select public.purge_expired_data()', '42501', 'client runs purge');
end;
$$;

select tests.reset_auth();
select tests.authenticate_as_service();

do $$
declare
  u public.ai_usage;
begin
  -- service role writes billing + usage, bypassing RLS
  insert into public.billing_events (provider, provider_event_id, event_type, user_id)
    values ('stripe', 'evt_123', 'customer.subscription.updated', tests.alice());
  insert into public.billing_events (provider, provider_event_id, event_type)
    values ('stripe', 'evt_123', 'customer.subscription.updated')
    on conflict (provider, provider_event_id) do nothing;
  assert (select count(*) from public.billing_events where provider_event_id = 'evt_123') = 1, 'webhook idempotency';

  update public.subscriptions set status = 'past_due' where provider_subscription_id = 'sub_alice';
  assert (select status from public.subscriptions where provider_subscription_id = 'sub_alice') = 'past_due', 'service updates subscription';

  u := public.increment_ai_usage(tests.alice(), 'chat_message', current_date, 1, 100, 50);
  u := public.increment_ai_usage(tests.alice(), 'chat_message', current_date, 1, 10, 5);
  assert u.request_count = 4 and u.input_tokens = 110 and u.output_tokens = 55, format('usage incremented: %s', row_to_json(u));
end;
$$;

select tests.reset_auth();
rollback;
