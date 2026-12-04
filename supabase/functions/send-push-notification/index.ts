import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function base64UrlToString(value: string): string {
  return value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
}

function buildVapidKey() {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!publicKey || !privateKey) throw new Error('Faltan las claves VAPID');
  const publicBytes = Uint8Array.from(atob(base64UrlToString(publicKey)), (char) => char.charCodeAt(0));
  if (publicBytes.length !== 65 || publicBytes[0] !== 4) throw new Error('La clave pública VAPID no es válida');
  const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return { kty: 'EC', crv: 'P-256', x: encode(publicBytes.slice(1, 33)), y: encode(publicBytes.slice(33, 65)), d: privateKey, ext: true };
}

const allowedOrigin = Deno.env.get('APP_ORIGIN') || 'https://logia-xi.vercel.app';
function isAllowedOrigin(origin: string | null): boolean {
  if (!origin || origin === allowedOrigin) return true;
  if (origin === 'https://logia-xi.vercel.app') return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

const corsHeaders = (origin: string | null) => ({
  'Access-Control-Allow-Origin': isAllowedOrigin(origin) ? (origin || allowedOrigin) : 'null',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
});

Deno.serve(async (request) => {
  const headers = corsHeaders(request.headers.get('Origin'));
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return response({ error: 'Método no permitido' }, 405, headers);
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader) throw new Error('No autenticado');
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: { user } } = await admin.auth.getUser(authHeader.replace('Bearer ', ''));
    if (!user) return response({ error: 'No autenticado' }, 401);

    const { data: rateAllowed, error: rateError } = await admin.rpc('consume_function_rate_limit', {
      p_user_id: user.id,
      p_action: 'send_push_notification',
      p_window_seconds: 600,
      p_limit: 10,
    });
    if (rateError) throw rateError;
    if (!rateAllowed) return response({ error: 'Límite temporal alcanzado. Intenta nuevamente más tarde.' }, 429, headers);

    const { data: profile } = await admin.from('profiles').select('technical_role, role_id, identity_verified, access_disabled').eq('id', user.id).maybeSingle();
    if (profile?.access_disabled) return response({ error: 'Cuenta deshabilitada' }, 403);
    const rawBody = await request.text();
    if (rawBody.length > 32_000) return response({ error: 'Solicitud demasiado grande' }, 413, headers);
    const requestPayload = JSON.parse(rawBody) as {
      recipientRoles?: string[];
      recipientEmails?: string[];
      subscriptionId?: string;
      minuteDegree?: 'aprendiz' | 'companero' | 'maestro';
      type?: string;
      [key: string]: unknown;
    };
    if (requestPayload.type === 'bien_general') {
      return response({ sent: 0, failed: 0, attempted: 0, removed: 0, disabled: true }, 200, headers);
    }
    const isNewRegistrationNotice = requestPayload.type === 'nuevo_registro';
    const isIdentityResubmission = requestPayload.type === 'identidad_reenviada';
    const isNewMinuteNotice = requestPayload.type === 'nueva_acta';
    const isMinuteCorrectionNotice = requestPayload.type === 'comentario_acta';
    const isAttendanceNotice = requestPayload.type === 'asistencia';
    const isBienGeneralNotice = requestPayload.type === 'bien_general';
    const elevated = Boolean(profile && !profile.access_disabled && (['admin', 'secretary'].includes(profile.technical_role) || profile.role_id === 'vm' || profile.role_id === 'sec'));
    const selfServiceNotice = Boolean(
      profile
      && !profile.access_disabled
      && (
        (profile.technical_role === 'member' && (isNewRegistrationNotice || isIdentityResubmission || isMinuteCorrectionNotice || isAttendanceNotice))
        || (isBienGeneralNotice && profile.identity_verified === true)
      )
    );
    if (!elevated && !selfServiceNotice) return response({ error: 'No autorizado' }, 403, headers);

    const { send: sendWebPush } = await import('https://esm.sh/@daaku/webpush@0.2.0?target=deno');
    const vapidKey = buildVapidKey();
    const { recipientRoles, recipientEmails, subscriptionId, minuteDegree, ...notificationPayload } = requestPayload;
    const rawTitle = String(notificationPayload.title || 'Nueva notificación');
    const rawNotificationBody = String(notificationPayload.body || '');
    if (requestPayload.type === 'aviso' && rawNotificationBody.length > 130) {
      return response({ error: 'El mensaje personalizado no puede superar 130 caracteres.' }, 400, headers);
    }
    const title = rawTitle.slice(0, requestPayload.type === 'aviso' ? 80 : 160);
    const body = rawNotificationBody.slice(0, requestPayload.type === 'aviso' ? 130 : 2000);
    const safeUrl = typeof notificationPayload.url === 'string' && /^\/(?!\/)[^\s]{0,300}$/.test(notificationPayload.url) ? notificationPayload.url : null;
    const payload = JSON.stringify({ ...notificationPayload, title, body, url: safeUrl });
    const notificationTag = typeof notificationPayload.tag === 'string'
      ? notificationPayload.tag.slice(0, 80)
      : null;
    // Los avisos manuales usan un tag determinista. Si el mismo envío se
    // repite en pocos minutos (doble clic, reintento o red inestable), no se
    // vuelve a insertar ni a entregar a los dispositivos.
    if (requestPayload.type === 'aviso' && notificationTag?.startsWith('aviso-manual-')) {
      const recentCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      const { data: recentNotification, error: recentNotificationError } = await admin
        .from('push_notifications')
        .select('id')
        .eq('tag', notificationTag)
        .gte('created_at', recentCutoff)
        .limit(1);
      if (recentNotificationError) throw recentNotificationError;
      if (recentNotification && recentNotification.length > 0) {
        return response({ sent: 0, removed: 0, duplicate: true }, 200, headers);
      }
    }
    let subscriptionsQuery = admin.from('push_subscriptions').select('id, endpoint, expiration_time, p256dh, auth, user_id').eq('enabled', true);
    let notificationRecipientIds: string[] = [];
    if (subscriptionId) {
      const { data: targetSubscription, error: targetError } = await admin
        .from('push_subscriptions')
        .select('id, user_id')
        .eq('id', subscriptionId)
        .eq('enabled', true)
        .maybeSingle();
      if (targetError) throw targetError;
      if (!targetSubscription) return response({ sent: 0, removed: 0 });
      notificationRecipientIds = [targetSubscription.user_id];
      subscriptionsQuery = subscriptionsQuery.eq('id', subscriptionId);
    } else if (isNewMinuteNotice) {
      if (!minuteDegree || !['aprendiz', 'companero', 'maestro'].includes(minuteDegree)) {
        return response({ error: 'El grado del acta es obligatorio' }, 400, headers);
      }
      const { data: profiles, error: profilesError } = await admin
        .from('profiles')
        .select('id, member_id, role_id, technical_role, identity_verified, access_disabled')
        .eq('identity_verified', true)
        .or('access_disabled.eq.false,access_disabled.is.null');
      if (profilesError) throw profilesError;

      const memberIds = (profiles || []).map((profile) => profile.member_id).filter(Boolean);
      const { data: members, error: membersError } = memberIds.length > 0
        ? await admin.from('members').select('id, degree, is_active, deleted_at').in('id', memberIds)
        : { data: [], error: null };
      if (membersError) throw membersError;

      const memberById = new Map((members || []).map((member) => [member.id, member]));
      const allowedDegrees = minuteDegree === 'aprendiz'
        ? new Set(['aprendiz'])
        : minuteDegree === 'companero'
          ? new Set(['aprendiz', 'companero'])
          : new Set(['aprendiz', 'companero', 'maestro']);
      const elevatedRoles = new Set(['admin', 'secretary', 'dignitary']);
      const elevatedRoleIds = new Set(['adm', 'sec', 'vm', 'ora']);
      notificationRecipientIds = (profiles || [])
        .filter((profile) => {
          if (elevatedRoles.has(profile.technical_role) || elevatedRoleIds.has(profile.role_id)) return true;
          const member = profile.member_id ? memberById.get(profile.member_id) : null;
          return Boolean(member && member.is_active && !member.deleted_at && allowedDegrees.has(member.degree));
        })
        .map((profile) => profile.id);
      if (notificationRecipientIds.length === 0) return response({ sent: 0, removed: 0 });
      subscriptionsQuery = subscriptionsQuery.in('user_id', notificationRecipientIds);
    } else if (isMinuteCorrectionNotice) {
      const { data: recipients, error: recipientsError } = await admin
        .from('profiles')
        .select('id')
        .or('technical_role.in.(admin,secretary),role_id.in.(adm,sec)')
        .or('access_disabled.eq.false,access_disabled.is.null');
      if (recipientsError) throw recipientsError;
      const recipientIds = (recipients || []).map((recipient) => recipient.id);
      if (recipientIds.length === 0) return response({ sent: 0, removed: 0 });
      notificationRecipientIds = recipientIds;
      subscriptionsQuery = subscriptionsQuery.in('user_id', recipientIds);
    } else if (isNewRegistrationNotice) {
      const { data: recipients, error: recipientsError } = await admin
        .from('profiles')
        .select('id')
        .in('role_id', ['sec', 'adm', 'vm'])
        .or('access_disabled.eq.false,access_disabled.is.null');
      if (recipientsError) throw recipientsError;
      const recipientIds = (recipients || []).map((recipient) => recipient.id);
      if (recipientIds.length === 0) return response({ sent: 0, removed: 0 });
      notificationRecipientIds = recipientIds;
      subscriptionsQuery = subscriptionsQuery.in('user_id', recipientIds);
    } else if (isIdentityResubmission) {
      const { data: recipients, error: recipientsError } = await admin
        .from('profiles')
        .select('id')
        .in('role_id', ['sec', 'adm', 'vm'])
        .or('access_disabled.eq.false,access_disabled.is.null');
      if (recipientsError) throw recipientsError;
      const recipientIds = (recipients || []).map((recipient) => recipient.id);
      if (recipientIds.length === 0) return response({ sent: 0, removed: 0 });
      notificationRecipientIds = recipientIds;
      subscriptionsQuery = subscriptionsQuery.in('user_id', recipientIds);
    } else if (isBienGeneralNotice) {
      // Bien General se entrega a todos los dispositivos push habilitados,
      // sin filtrar por rol, grado o estado del registro del miembro.
      notificationRecipientIds = [];
    } else if ((recipientRoles && recipientRoles.length > 0) || (recipientEmails && recipientEmails.length > 0)) {
      const recipientIds = new Set<string>();
      if (recipientRoles && recipientRoles.length > 0) {
        const { data: recipients, error: recipientsError } = await admin
          .from('profiles')
          .select('id')
          .in('role_id', recipientRoles)
          .or('access_disabled.eq.false,access_disabled.is.null');
        if (recipientsError) throw recipientsError;
        (recipients || []).forEach((recipient) => recipientIds.add(recipient.id));
      }
      if (recipientEmails && recipientEmails.length > 0) {
        const normalizedEmails = recipientEmails.map((email) => email.trim().toLowerCase()).filter(Boolean);
        const { data: recipients, error: recipientsError } = await admin
          .from('profiles')
          .select('id')
          .in('email', normalizedEmails)
          .or('access_disabled.eq.false,access_disabled.is.null');
        if (recipientsError) throw recipientsError;
        (recipients || []).forEach((recipient) => recipientIds.add(recipient.id));
      }
      if (recipientIds.size === 0) return response({ sent: 0, removed: 0 });
      notificationRecipientIds = Array.from(recipientIds);
      subscriptionsQuery = subscriptionsQuery.in('user_id', notificationRecipientIds);
    } else {
      const { data: recipients, error: recipientsError } = await admin
        .from('profiles')
        .select('id, member_id, identity_verified')
        .eq('identity_verified', true)
        .or('access_disabled.eq.false,access_disabled.is.null');
      if (recipientsError) throw recipientsError;
      const memberIds = (recipients || []).map((recipient) => recipient.member_id).filter(Boolean);
      const { data: members, error: membersError } = memberIds.length > 0
        ? await admin.from('members').select('id, is_active, deleted_at').in('id', memberIds)
        : { data: [], error: null };
      if (membersError) throw membersError;
      const activeMemberIds = new Set((members || [])
        .filter((member) => member.is_active && !member.deleted_at)
        .map((member) => member.id));
      notificationRecipientIds = (recipients || [])
        .filter((recipient) => !recipient.member_id || activeMemberIds.has(recipient.member_id))
        .map((recipient) => recipient.id);
    }

    // Bien General usa exclusivamente Web Push. No se guarda en la bandeja
    // interna de notificaciones, para que el chat no genere avisos persistentes.
    if (notificationRecipientIds.length > 0 && !isBienGeneralNotice) {
      const { error: notificationError } = await admin.from('push_notifications').insert(
        notificationRecipientIds.map((userId) => ({
          user_id: userId,
          title,
          body,
          url: safeUrl,
          tag: notificationTag,
          type: notificationPayload.type ? String(notificationPayload.type) : 'aviso',
        })),
      );
      if (notificationError) throw notificationError;
    }
    const { data: subscriptions, error } = await subscriptionsQuery;
    if (error) throw error;
    let sent = 0;
    let removed = 0;
    let failed = 0;
    for (const subscription of subscriptions || []) {
      try {
        await sendWebPush(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          payload,
          {
            ttl: 3600,
            topic: notificationTag || 'logia-notificacion',
            subscriber: Deno.env.get('VAPID_SUBJECT') || 'mailto:secretaria@unionfraternal21.org',
            vapid: vapidKey,
          },
        );
        sent++;
      } catch (error) {
        const statusCode = (error as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('id', subscription.id);
          removed++;
        } else {
          failed++;
        }
      }
    }
    return response({ sent, failed, attempted: (subscriptions || []).length, removed, recipients: notificationRecipientIds.length }, 200, headers);
  } catch (error) {
    console.error('send-push-notification failed', error);
    return response({ error: error instanceof Error ? error.message : 'No se pudo procesar la notificación' }, 500, headers);
  }
});

function response(body: unknown, status = 200, headers = corsHeaders(null)) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
}
