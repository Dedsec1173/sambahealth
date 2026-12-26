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
      floatingActionButton: Padding(
        padding: const EdgeInsets.only(bottom: 88),
        child: FloatingActionButton.extended(
          onPressed: () async {
            await context.push('/messages/new');
            _load();
          },
          icon: const Icon(Icons.edit_rounded),
          label: Text(fr ? 'Écrire à un médecin' : 'Message a doctor'),
        ),
      ),
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: RefreshIndicator(
            color: AppColors.forest,
            backgroundColor: AppColors.cream,
            onRefresh: _load,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 160),
              children: [
                FadeSlideIn(
                  child: ScreenTitle(
                    title: fr ? 'Boîte de réception' : 'Inbox',
                    subtitle: fr
                        ? 'Messages, résultats et rappels de vos soins.'
                        : 'Messages, results and care updates.',
                  ),
                ),
                const SizedBox(height: 16),
                if (_feed.items.isNotEmpty) ...[
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          fr ? 'Notifications' : 'Notifications',
                          style: GoogleFonts.manrope(
                            fontWeight: FontWeight.w800,
                            fontSize: 16,
                          ),
                        ),
                      ),
                      if (_feed.unread > 0)
                        TextButton(
                          onPressed: _markAllRead,
                          child: Text(
                            fr ? 'Tout marquer comme lu' : 'Mark all read',
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  for (final item in _feed.items.take(8))
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: SambaCard(
                        padding: EdgeInsets.zero,
                        child: ListTile(
                          leading: Icon(
                            item.kind.contains('lab') ||
                                    item.kind.contains('result')
                                ? Icons.science_rounded
                                : item.kind.contains('refill') ||
                                      item.kind.contains('pharmacy')
                                    ? Icons.medication_rounded
                                    : item.kind.contains('reminder') ||
                                          item.kind.contains('appointment')
                                        ? Icons.event_available_rounded
                                        : Icons.notifications_rounded,
                            color: item.unread
                                ? AppColors.forest
                                : AppColors.muted,
                          ),
                          title: Text(
                            item.title,
                            style: GoogleFonts.manrope(
                              fontWeight:
                                  item.unread ? FontWeight.w800 : FontWeight.w600,
                            ),
                          ),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                item.body,
                                style: GoogleFonts.manrope(
                                  fontSize: 12.5,
                                  color: AppColors.muted,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                DateFormat(
                                  'd MMM yyyy, HH:mm',
                                  Localizations.localeOf(context).toString(),
                                ).format(doualaDisplay(item.createdAt)),
                                style: GoogleFonts.manrope(
                                  fontSize: 11.5,
                                  color: AppColors.muted,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ],
                          ),
                          trailing: item.unread
                              ? const Icon(
                                  Icons.circle,
                                  size: 9,
                                  color: AppColors.clay,
                                )
                              : null,
                          onTap: () => _openNotification(item),
                        ),
                      ),
                    ),
                  const SizedBox(height: 10),
                  Text(
                    fr ? 'Conversations' : 'Conversations',
                    style: GoogleFonts.manrope(
                      fontWeight: FontWeight.w800,
                      fontSize: 16,
                    ),
                  ),
                  const SizedBox(height: 6),
                ],
                if (_loading)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 40),
                    child: Center(child: CircularProgressIndicator()),
                  )
                else if (_error != null)
                  SambaCard(
                    child: Text(
                      _error!,
                      style: GoogleFonts.manrope(
                        color: AppColors.danger,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  )
                else if (_threads.isEmpty)
                  FadeSlideIn(
                    order: 1,
                    child: SambaCard(
                      child: Text(
                        fr
                            ? 'Aucune conversation. Touchez Écrire à un médecin pour écrire à un soignant de l\'annuaire public.'
                            : 'No conversations yet. Tap Message a doctor to write to a clinician from the public directory.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  )
                else
                  for (var i = 0; i < _threads.length; i++)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: FadeSlideIn(
                        order: 1 + i,
                        child: _ThreadTile(
                          thread: _threads[i],
                          onOpen: () async {
                            await context.push('/messages/${_threads[i].id}');
                            _load();
                          },
                        ),
                      ),
                    ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ThreadTile extends StatelessWidget {
  const _ThreadTile({required this.thread, required this.onOpen});

  final MessageThread thread;
  final VoidCallback onOpen;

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
          const IconTile(
            icon: Icons.medical_services_rounded,
            tint: AppColors.mintSoft,
            color: AppColors.forest,
            size: 46,
          ),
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
