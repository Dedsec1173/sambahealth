import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/api/care_network_api.dart';
import '../../data/models/models.dart';
import '../shell/app_shell.dart';

class MessagesScreen extends ConsumerStatefulWidget {
  const MessagesScreen({super.key});

  @override
  ConsumerState<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends ConsumerState<MessagesScreen> {
  List<MessageThread> _threads = const [];
  NotificationFeed _feed = const NotificationFeed();
  var _loading = true;
  String? _error;
  int _tab = 0; // 0 = conversations, 1 = notifications

  @override
  void initState() {
    super.initState();
    appShellBranchIndex.addListener(_onBranchChanged);
    _load();
  }

  @override
  void dispose() {
    appShellBranchIndex.removeListener(_onBranchChanged);
    super.dispose();
  }

  /// The inbox lives in a persistent tab: reload it when the patient comes
  /// back to it, so new refills, bookings and messages appear in previews.
  void _onBranchChanged() {
    if (appShellBranchIndex.value == 2 && mounted) _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final api = ref.read(walletProvider.notifier).apiForCompanion;
      var feed = const NotificationFeed();
      try {
        feed = await api.notifications();
      } catch (_) {
        // Older servers have no feed yet; the inbox still works.
      }
      final threads = await ref.read(walletProvider.notifier).listMessageThreads();
      if (!mounted) return;
      setState(() {
        _threads = threads;
        _feed = feed;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _openNotification(PatientNotification item) async {
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      await api.markNotificationsRead(id: item.id);
    } catch (_) {}
    await _load();
    if (!mounted) return;
    if (item.route.startsWith('/')) {
      await context.push(item.route);
      if (mounted) _load();
    }
  }

  Future<void> _markAllRead() async {
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      await api.markNotificationsRead();
    } catch (_) {}
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    return Scaffold(
      floatingActionButtonLocation: FloatingActionButtonLocation.endFloat,
      floatingActionButton: _tab == 0
          ? Padding(
              padding: const EdgeInsets.only(bottom: 88),
              child: FloatingActionButton(
                onPressed: () async {
                  await context.push('/messages/new');
                  _load();
                },
                backgroundColor: AppColors.forest,
                foregroundColor: Colors.white,
                child: const Icon(Icons.edit_rounded),
              ),
            )
          : null,
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
                child: FadeSlideIn(
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(
                          fr ? 'Boîte de réception' : 'Inbox',
                          style: GoogleFonts.fraunces(
                            fontSize: 26,
                            fontWeight: FontWeight.w600,
                            color: AppColors.ink,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Container(
                  decoration: BoxDecoration(
                    color: AppColors.sand,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: AppColors.line),
                  ),
                  padding: const EdgeInsets.all(4),
                  child: Row(
                    children: [
                      Expanded(
                        child: GestureDetector(
                          onTap: () => setState(() => _tab = 0),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 200),
                            padding: const EdgeInsets.symmetric(vertical: 10),
                            decoration: BoxDecoration(
                              color: _tab == 0 ? AppColors.cream : Colors.transparent,
                              borderRadius: BorderRadius.circular(10),
                              boxShadow: _tab == 0
                                  ? [BoxShadow(color: AppColors.ink.withValues(alpha: 0.06), blurRadius: 8, offset: const Offset(0, 2))]
                                  : null,
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(Icons.chat_bubble_rounded, size: 16,
                                    color: _tab == 0 ? AppColors.forest : AppColors.muted),
                                const SizedBox(width: 6),
                                Text(
                                  fr ? 'Messages' : 'Messages',
                                  style: GoogleFonts.manrope(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 13.5,
                                    color: _tab == 0 ? AppColors.forest : AppColors.muted,
                                  ),
                                ),
                                if (_threads.any((t) => t.unreadCount > 0)) ...[
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: AppColors.forest,
                                      borderRadius: BorderRadius.circular(99),
                                    ),
                                    child: Text(
                                      '${_threads.where((t) => t.unreadCount > 0).length}',
                                      style: GoogleFonts.manrope(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                      Expanded(
                        child: GestureDetector(
                          onTap: () => setState(() => _tab = 1),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 200),
                            padding: const EdgeInsets.symmetric(vertical: 10),
                            decoration: BoxDecoration(
                              color: _tab == 1 ? AppColors.cream : Colors.transparent,
                              borderRadius: BorderRadius.circular(10),
                              boxShadow: _tab == 1
                                  ? [BoxShadow(color: AppColors.ink.withValues(alpha: 0.06), blurRadius: 8, offset: const Offset(0, 2))]
                                  : null,
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(Icons.notifications_rounded, size: 16,
                                    color: _tab == 1 ? AppColors.forest : AppColors.muted),
                                const SizedBox(width: 6),
                                Text(
                                  'Notifications',
                                  style: GoogleFonts.manrope(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 13.5,
                                    color: _tab == 1 ? AppColors.forest : AppColors.muted,
                                  ),
                                ),
                                if (_feed.unread > 0) ...[
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(
                                      color: AppColors.danger,
                                      borderRadius: BorderRadius.circular(99),
                                    ),
                                    child: Text(
                                      '${_feed.unread}',
                                      style: GoogleFonts.manrope(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Expanded(
                child: RefreshIndicator(
                  color: AppColors.forest,
                  backgroundColor: AppColors.cream,
                  onRefresh: _load,
                  child: _tab == 0
                      ? _buildConversations(fr)
                      : _buildNotifications(fr),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildConversations(bool fr) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 160),
        children: [
          SambaCard(
            child: Text(
              _error!,
              style: GoogleFonts.manrope(color: AppColors.danger, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      );
    }
    if (_threads.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 160),
        children: [
          FadeSlideIn(
            child: Center(
              child: Column(
                children: [
                  const SizedBox(height: 40),
                  Container(
                    width: 80,
                    height: 80,
                    decoration: BoxDecoration(
                      color: AppColors.mintSoft,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.chat_bubble_outline_rounded, size: 36, color: AppColors.forest),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    fr ? 'Aucune conversation' : 'No conversations yet',
                    style: GoogleFonts.fraunces(
                      fontSize: 20,
                      fontWeight: FontWeight.w600,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    fr
                        ? 'Touchez + pour écrire à un médecin.'
                        : 'Tap + to message a doctor.',
                    textAlign: TextAlign.center,
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      height: 1.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      );
    }
    return ListView.builder(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 160),
      itemCount: _threads.length,
      itemBuilder: (context, i) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: FadeSlideIn(
          order: i,
          child: _ThreadTile(
            thread: _threads[i],
            apiBaseUrl: ref.read(walletProvider).apiBaseUrl,
            onOpen: () async {
              await context.push('/messages/${_threads[i].id}');
              _load();
            },
          ),
        ),
      ),
    );
  }

  Widget _buildNotifications(bool fr) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_feed.items.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 160),
        children: [
          FadeSlideIn(
            child: Center(
              child: Column(
                children: [
                  const SizedBox(height: 40),
                  Container(
                    width: 80,
                    height: 80,
                    decoration: BoxDecoration(
                      color: AppColors.infoSoft,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(Icons.notifications_none_rounded, size: 36, color: AppColors.forest),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    fr ? 'Aucune notification' : 'No notifications',
                    style: GoogleFonts.fraunces(
                      fontSize: 20,
                      fontWeight: FontWeight.w600,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    fr
                        ? 'Les résultats, rappels et mises à jour apparaîtront ici.'
                        : 'Results, reminders and updates will appear here.',
                    textAlign: TextAlign.center,
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      height: 1.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      );
    }
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 160),
      children: [
        if (_feed.unread > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton.icon(
                  onPressed: _markAllRead,
                  icon: const Icon(Icons.done_all_rounded, size: 16),
                  label: Text(fr ? 'Tout marquer comme lu' : 'Mark all read'),
                ),
              ],
            ),
          ),
        for (var i = 0; i < _feed.items.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: FadeSlideIn(
              order: i,
              child: _NotificationTile(
                item: _feed.items[i],
                onTap: () => _openNotification(_feed.items[i]),
              ),
            ),
          ),
      ],
    );
  }
}

class _NotificationTile extends StatelessWidget {
  const _NotificationTile({required this.item, required this.onTap});

  final PatientNotification item;
  final VoidCallback onTap;

  IconData get _icon {
    if (item.kind.contains('lab') || item.kind.contains('result')) return Icons.science_rounded;
    if (item.kind.contains('refill') || item.kind.contains('pharmacy')) return Icons.medication_rounded;
    if (item.kind.contains('reminder') || item.kind.contains('appointment')) return Icons.event_available_rounded;
    return Icons.notifications_rounded;
  }

  Color get _iconBg {
    if (item.kind.contains('lab') || item.kind.contains('result')) return AppColors.claySoft;
    if (item.kind.contains('refill') || item.kind.contains('pharmacy')) return AppColors.infoSoft;
    if (item.kind.contains('reminder') || item.kind.contains('appointment')) return AppColors.mintSoft;
    return AppColors.goldSoft;
  }

  @override
  Widget build(BuildContext context) {
    return SambaCard(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      child: Row(
        children: [
          Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(
              color: _iconBg,
              borderRadius: BorderRadius.circular(14),
            ),
            child: Icon(_icon, size: 22, color: item.unread ? AppColors.forest : AppColors.muted),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.title,
                  style: GoogleFonts.manrope(
                    fontWeight: item.unread ? FontWeight.w800 : FontWeight.w600,
                    fontSize: 14,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  item.body,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.manrope(
                    fontSize: 12.5,
                    color: AppColors.muted,
                    height: 1.35,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  DateFormat(
                    'd MMM, HH:mm',
                    Localizations.localeOf(context).toString(),
                  ).format(doualaDisplay(item.createdAt)),
                  style: GoogleFonts.manrope(
                    fontSize: 11,
                    color: AppColors.muted,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
          if (item.unread)
            Container(
              width: 10,
              height: 10,
              decoration: const BoxDecoration(
                color: AppColors.forest,
                shape: BoxShape.circle,
              ),
            ),
        ],
      ),
    );
  }
}

class _ThreadTile extends StatelessWidget {
  const _ThreadTile({required this.thread, required this.onOpen, this.apiBaseUrl = ''});

  final MessageThread thread;
  final VoidCallback onOpen;
  final String apiBaseUrl;

  Widget _buildAvatar() {
    final photoUrl = thread.clinicianPhotoUrl;
    if (photoUrl.isEmpty) {
      return const CircleAvatar(
        radius: 23,
        backgroundColor: AppColors.infoSoft,
        child: Icon(Icons.person_rounded, color: AppColors.forest, size: 24),
      );
    }
    final fullUrl = photoUrl.startsWith('http') ? photoUrl : '$apiBaseUrl$photoUrl';
    return CircleAvatar(
      radius: 23,
      backgroundColor: AppColors.infoSoft,
      backgroundImage: NetworkImage(fullUrl),
    );
  }

  @override
  Widget build(BuildContext context) {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final preview =
        thread.lastMessage?.body ?? (fr ? 'Aucun message' : 'No messages yet');
    final when = thread.updatedAt == null
        ? ''
        : DateFormat(
            'd MMM HH:mm',
            fr ? 'fr' : 'en',
          ).format(doualaDisplay(thread.updatedAt!));

    return SambaCard(
      onTap: onOpen,
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          _buildAvatar(),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        thread.clinicianName,
                        style: GoogleFonts.manrope(
                          fontWeight: FontWeight.w800,
                          fontSize: 15.5,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                    if (thread.unreadCount > 0)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.forest,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '${thread.unreadCount}',
                          style: GoogleFonts.manrope(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                            fontSize: 11,
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  context.l10n.specialtyLabel(thread.clinicianSpecialty),
                  style: GoogleFonts.manrope(
                    color: AppColors.forest,
                    fontWeight: FontWeight.w700,
                    fontSize: 12.5,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  preview,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    height: 1.35,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (when.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    when,
                    style: GoogleFonts.manrope(
                      color: AppColors.muted,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const Icon(Icons.chevron_right_rounded, color: AppColors.muted),
        ],
      ),
    );
  }
}
