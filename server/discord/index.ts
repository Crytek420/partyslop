import {
  ActivityType,
  AttachmentBuilder,
  Client,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Interaction,
  type MessageCreateOptions,
  type MessageEditOptions,
  type SendableChannels,
} from 'discord.js';
import { LobbyPoster, type DiscordTransport, type OutMessage } from './bot.ts';
import type { AdminDiscord } from '../../shared/protocol.ts';
import type { Deps, DiscordService, DiscordState } from '../types.ts';

/**
 * The Discord bot (DISCORD=1 + DISCORD_TOKEN): posts every open lobby as a live card to the
 * channels it was added to with /join (/leave stops it). Runs in the partyslop process; a bad token
 * or a lost connection never affects the game server. The card logic lives in bot.ts/card.ts.
 */

/** What the bot needs in a channel – also the permissions of the invite link. */
const NEEDED = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.SendMessagesInThreads,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks,
];

export function inviteUrl(clientId: string): string {
  const perms = PermissionsBitField.resolve(NEEDED).toString();
  return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(clientId)}&scope=bot%20applications.commands&permissions=${perms}`;
}

/**
 * The bot's custom status: the running image version – "v0.4.0" for a release, "beta-abc1234" for
 * :beta, the branch ("feat-xyz") for a pull-request image.
 */
export function statusText(version: string): string {
  return /^\d+\.\d+\.\d+/.test(version) ? `v${version}` : version;
}

/** The application id is the first part of the token (base64). */
export function clientIdFromToken(token: string): string {
  try {
    const id = Buffer.from(token.split('.')[0] || '', 'base64').toString('utf8');
    return /^\d{15,25}$/.test(id) ? id : '';
  } catch {
    return '';
  }
}

export function startDiscord(deps: Deps): DiscordService {
  const { config, store, i18n } = deps;
  const rooms = deps.rooms!;
  const t = i18n.t;
  const log = (...a: unknown[]) => console.log('[discord]', ...a);
  const state: DiscordState = (store.data.discord ??= { channels: {}, messages: {} });
  state.channels ??= {};
  state.messages ??= {};

  let status: AdminDiscord['state'] = 'connecting';
  let error = '';
  let user = '';
  let clientId = config.discord.clientId || clientIdFromToken(config.discord.token);

  const poster = new LobbyPoster(
    state,
    {
      codes: () => [...rooms.rooms.keys()],
      snapshot: (code) => rooms.get(code)?.discordSnapshot() ?? null,
    },
    { t, avatars: config.discord.avatars, save: () => store.save(), log },
  );
  rooms.events.on('lobby', (ev) => poster.onLobby(ev));

  // shown under the bot's name in the member list; given to the client so every new session (not
  // just a resumed one) identifies with it
  const presence = {
    activities: [{ type: ActivityType.Custom, name: 'version', state: statusText(config.version) }],
  };
  const client = new Client({ intents: [GatewayIntentBits.Guilds], presence });

  async function channel(id: string): Promise<SendableChannels> {
    const ch = await client.channels.fetch(id);
    if (!ch || !ch.isSendable())
      throw Object.assign(new Error('channel not sendable'), { code: 50013 });
    return ch;
  }
  const files = (m: OutMessage) =>
    m.files.map((f) => new AttachmentBuilder(f.data, { name: f.name }));
  const transport: DiscordTransport = {
    async send(id, m) {
      const msg = await (
        await channel(id)
      ).send({ components: m.components, flags: m.flags, files: files(m) } as MessageCreateOptions);
      return msg.id;
    },
    async edit(id, messageId, m) {
      // attachments: [] drops the old roster picture, files brings the current one
      await (
        await channel(id)
      ).messages.edit(messageId, {
        components: m.components,
        flags: m.flags,
        files: files(m),
        attachments: [],
      } as MessageEditOptions);
    },
    async remove(id, messageId) {
      await (await channel(id)).messages.delete(messageId);
    },
  };

  const commands = [
    new SlashCommandBuilder()
      .setName('join')
      .setDescription(t('discord.cmd.join'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .setContexts(InteractionContextType.Guild),
    new SlashCommandBuilder()
      .setName('leave')
      .setDescription(t('discord.cmd.leave'))
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .setContexts(InteractionContextType.Guild),
  ];

  const reply = (i: ChatInputCommandInteraction, content: string) =>
    i.reply({ content, flags: MessageFlags.Ephemeral });

  async function onCommand(i: ChatInputCommandInteraction) {
    if (!i.inGuild() || !i.channelId) return reply(i, t('discord.cmd.guildOnly'));
    if (i.commandName === 'join') {
      // the bot's own permissions in this channel
      const missing = new PermissionsBitField(i.appPermissions).missing([
        PermissionFlagsBits.ViewChannel,
        i.channel?.isThread()
          ? PermissionFlagsBits.SendMessagesInThreads
          : PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AttachFiles,
      ]);
      if (missing.length) return reply(i, t('discord.cmd.missing', { perms: missing.join(', ') }));
      const r = poster.subscribe(i.channelId, {
        guildId: i.guildId,
        guildName: i.guild?.name ?? '',
        channelName: (i.channel && 'name' in i.channel && i.channel.name) || i.channelId,
        addedBy: i.user.username,
        addedAt: Date.now(),
      });
      log(
        `/join in #${state.channels[i.channelId]?.channelName} (${i.guild?.name}) von ${i.user.username}${r === 'already' ? ' – war schon aktiv' : ''}`,
      );
      return reply(
        i,
        t(r === 'already' ? 'discord.cmd.already' : 'discord.cmd.joined', { n: rooms.rooms.size }),
      );
    }
    if (i.commandName === 'leave') {
      const ok = poster.unsubscribe(i.channelId);
      if (ok) log(`/leave in Kanal ${i.channelId} von ${i.user.username}`);
      return reply(i, t(ok ? 'discord.cmd.left' : 'discord.cmd.notJoined'));
    }
  }

  client.on(Events.InteractionCreate, (i: Interaction) => {
    if (!i.isChatInputCommand()) return;
    onCommand(i).catch((e) => log('Befehl fehlgeschlagen:', e?.message || e));
  });

  client.once(Events.ClientReady, async (c) => {
    status = 'online';
    error = '';
    user = c.user.tag;
    clientId = config.discord.clientId || c.application.id;
    log(`Eingeloggt als ${user} – einladen: ${inviteUrl(clientId)}`);
    if (!config.publicUrl)
      log(
        'Hinweis: PUBLIC_URL fehlt – der Beitreten-Knopf führt auf die Adresse des TVs (meist nur im selben WLAN nutzbar).',
      );
    try {
      await c.application.commands.set(commands.map((cmd) => cmd.toJSON()));
    } catch (e) {
      log('Slash-Befehle konnten nicht registriert werden:', (e as Error).message);
    }
    // servers the bot was removed from while it was offline
    for (const [id, ch] of Object.entries(state.channels))
      if (!c.guilds.cache.has(ch.guildId)) poster.unsubscribe(id);
    poster.attach(transport);
    // the "Auf Discord" switch appears on TVs and VIP phones
    for (const r of rooms.rooms.values()) r.broadcastRoom();
  });
  client.on(Events.ShardDisconnect, () => {
    if (status === 'online') status = 'connecting';
  });
  client.on(Events.ShardResume, () => {
    status = 'online';
  });
  client.on(Events.ShardReady, () => {
    if (user) status = 'online';
  });
  client.on(Events.Error, (e) => log('Fehler:', e.message));
  client.on(Events.GuildDelete, (g) => {
    for (const [id, ch] of Object.entries(state.channels))
      if (ch.guildId === g.id) poster.unsubscribe(id);
  });
  client.on(Events.ChannelDelete, (ch) => {
    poster.unsubscribe(ch.id);
  });
  client.on(Events.ThreadDelete, (th) => {
    poster.unsubscribe(th.id);
  });

  if (!config.discord.token) {
    status = 'error';
    error = t('discord.admin.noToken');
    log('DISCORD=1, aber DISCORD_TOKEN fehlt – der Bot bleibt aus.');
  } else {
    if (clientId) log(`Verbinde… Einladen: ${inviteUrl(clientId)}`);
    client.login(config.discord.token).catch((e: Error) => {
      status = 'error';
      error = e.message;
      log('Anmeldung fehlgeschlagen:', e.message);
    });
  }

  return {
    get online() {
      return status === 'online';
    },
    status: () => ({
      state: status,
      error: error || undefined,
      user: user || undefined,
      inviteUrl: clientId ? inviteUrl(clientId) : undefined,
      publicUrlMissing: !config.publicUrl,
      guilds: [...client.guilds.cache.values()].map((g) => ({ id: g.id, name: g.name })),
      channels: Object.entries(state.channels).map(([id, ch]) => ({
        id,
        guildName: ch.guildName,
        channelName: ch.channelName,
        addedBy: ch.addedBy,
        addedAt: ch.addedAt,
      })),
    }),
    unsubscribe: (id) => poster.unsubscribe(id),
    channelsOf: (code) => poster.channelsOf(code),
    stop() {
      poster.detach();
      void client.destroy();
    },
  };
}
