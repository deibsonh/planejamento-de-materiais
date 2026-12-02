select cron.schedule('planning-expire-notifications', '0 * * * *', $job$
  update public.planning_workspace as workspace
  set payload = jsonb_set(workspace.payload, '{notifications}', (
        select coalesce(jsonb_agg(item.notification order by item.position), '[]'::jsonb)
        from jsonb_array_elements(workspace.payload->'notifications') with ordinality as item(notification, position)
        where (item.notification->>'createdAt')::timestamptz >= now() - interval '960 hours'
      )),
      version = workspace.version + 1
  where workspace.id = 1
    and exists (
      select 1
      from jsonb_array_elements(workspace.payload->'notifications') as item(notification)
      where (item.notification->>'createdAt')::timestamptz < now() - interval '960 hours'
    );
$job$);
