import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../data/models/models.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import 'companion_table.dart';

class CompanionScreen extends ConsumerStatefulWidget {
  const CompanionScreen({super.key, this.initialPrompt});

  final String? initialPrompt;

  @override
  ConsumerState<CompanionScreen> createState() => _CompanionScreenState();
}

class _CompanionScreenState extends ConsumerState<CompanionScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';

  String _localizeError(String raw) {
    if (!_fr) return raw;
    final text = raw.trim();
    switch (text) {
      case 'The assistant could not answer just now. Please try again in a moment.':
        return 'L\'assistant n\'a pas pu répondre pour le moment. Réessayez dans un instant.';
      case 'The assistant is temporarily unavailable. Please try again.':
        return 'L\'assistant est temporairement indisponible. Réessayez.';
      case 'The AI service could not answer. Try again in a moment.':
        return 'Le service d\'IA n\'a pas pu répondre. Réessayez dans un instant.';
    }
    return raw;
  }

  // The assistant acts, not only explains: these start real actions.
  List<({String label, IconData icon})> _prompts(bool fr) => [
    (
      label: fr ? 'Réserve mon examen de labo' : 'Book my lab test',
      icon: Icons.science_rounded,
    ),
    (
      label: fr
          ? 'Renouvelle mon médicament dans une pharmacie proche'
          : 'Renew my medicine at a pharmacy near me',
      icon: Icons.local_pharmacy_rounded,
    ),
    (
      label: fr
          ? 'Rappelle-moi de prendre mon traitement'
          : 'Remind me to take my medicine',
      icon: Icons.alarm_add_rounded,
    ),
    (
      label: fr ? 'Prends-moi un rendez-vous' : 'Book me a doctor visit',
      icon: Icons.event_rounded,
    ),
    (
      label: fr
          ? 'Que veulent dire mes résultats ?'
          : 'What do my lab results mean?',
      icon: Icons.biotech_rounded,
    ),
    (
      label: fr ? 'Explique ma dernière visite' : 'Explain my last visit',
      icon: Icons.history_rounded,
    ),
  ];

  bool _initialPromptSent = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      if (!mounted) return;
      await ref.read(companionProvider.notifier).open();
      if (!mounted) return;
      final prompt = widget.initialPrompt;
      if (prompt != null && prompt.isNotEmpty && !_initialPromptSent) {
        _initialPromptSent = true;
        _send(prompt);
      }
    });
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _scrollToEnd() {
    Future<void>.delayed(const Duration(milliseconds: 140), () {
      if (!_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent + 120,
        duration: const Duration(milliseconds: 340),
        curve: Curves.easeOutCubic,
      );
    });
  }

  void _send(String text) {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;
    ref.read(companionProvider.notifier).ask(trimmed);
    _input.clear();
    _scrollToEnd();
  }

  Future<void> _confirmReset() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(
          _fr ? 'Commencer une nouvelle conversation ?' : 'Start a new conversation?',
        ),
        content: Text(
          _fr
              ? 'Cela efface la conversation de l\'assistant enregistrée sur le serveur. Votre dossier médical n\'est pas modifié.'
              : 'This clears the assistant conversation saved on the server. Your medical record is not affected.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(_fr ? 'Annuler' : 'Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(_fr ? 'Effacer' : 'Clear'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    await ref.read(companionProvider.notifier).reset();
    _scrollToEnd();
  }

  @override
  Widget build(BuildContext context) {
    // A new turn (question or answer) must come into view. `_send` scrolls
    // optimistically, but the answer arrives later, so re-scroll on append.
    ref.listen<CompanionState>(companionProvider, (previous, next) {
      if (previous?.messages.length != next.messages.length) {
        WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToEnd());
      }
    });
    final state = ref.watch(companionProvider);
    final messages = state.messages;

    final hasMessages = messages.isNotEmpty;
    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: Column(
            children: [
              _header(state, compact: hasMessages),
              if (!hasMessages) ...[
                const SizedBox(height: 12),
                if (state.nudges.isNotEmpty) ...[
                  _nudges(state.nudges),
                  const SizedBox(height: 10),
                ],
                _promptChips(),
              ],
              Expanded(
                child: ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.fromLTRB(20, 14, 20, 12),
                  itemCount: messages.isEmpty ? 1 : messages.length + 1,
                  itemBuilder: (context, index) {
                    if (messages.isEmpty) {
                      return _emptyState(state);
                    }
                    if (index == messages.length) {
                      return _trailing(state);
                    }
                    return _bubble(messages[index]);
                  },
                ),
              ),
              _composer(state.busy),
            ],
          ),
        ),
      ),
    );
  }

  Widget _header(CompanionState state, {bool compact = false}) {
    final (label, color, live) = switch (state.engine) {
      CompanionEngine.live => (
          _fr ? 'IA · en ligne' : 'AI · live',
          AppColors.leaf,
          true,
        ),
      CompanionEngine.unavailable => (
          _fr ? 'IA · indisponible' : 'AI · unavailable',
          AppColors.ward,
          false,
        ),
      CompanionEngine.unknown => (
          _fr ? 'Vérification…' : 'Checking…',
          AppColors.muted,
          false,
        ),
    };
    if (compact) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 6, 8, 0),
        child: Row(
          children: [
            const SambaMark(size: 32),
            const SizedBox(width: 10),
            Text(
              _fr ? 'Assistant IA' : 'AI companion',
              style: GoogleFonts.fraunces(
                fontSize: 18,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(width: 8),
            LiveDot(live: live, color: color),
            const Spacer(),
            IconButton(
              tooltip: _fr ? 'Nouvelle conversation' : 'New conversation',
              onPressed: _confirmReset,
              icon: const Icon(Icons.restart_alt_rounded, size: 20),
            ),
          ],
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 10, 12, 0),
      child: FadeSlideIn(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const SambaMark(size: 46),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _fr ? 'Assistant IA' : 'AI companion',
                        style: GoogleFonts.fraunces(
                          fontSize: 25,
                          fontWeight: FontWeight.w600,
                          color: AppColors.ink,
                          letterSpacing: -0.4,
                        ),
                      ),
                      Row(
                        children: [
                          LiveDot(live: live, color: color),
                          const SizedBox(width: 5),
                          Text(
                            label,
                            style: GoogleFonts.manrope(
                              color: color,
                              fontWeight: FontWeight.w700,
                              fontSize: 12.5,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: _fr ? 'Nouvelle conversation' : 'New conversation',
                  onPressed: _confirmReset,
                  icon: const Icon(Icons.restart_alt_rounded),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(13),
              decoration: BoxDecoration(
                color: AppColors.infoSoft,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: AppColors.info.withValues(alpha: 0.12),
                ),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(
                    Icons.shield_rounded,
                    color: AppColors.info,
                    size: 18,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      _fr
                          ? 'Assistant santé : il explique, réserve, rappelle et prépare vos demandes. Il ne pose pas de diagnostic, ne change pas votre traitement et ne remplace pas un professionnel de santé.'
                          : 'Health assistant: it explains, books, reminds and prepares your requests. It does not diagnose, does not change treatment, and does not replace a health professional.',
                      style: GoogleFonts.manrope(
                        color: AppColors.info,
                        fontWeight: FontWeight.w600,
                        height: 1.4,
                        fontSize: 12.5,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// Proactive suggestions: "Have you done your test?", visit coming up...
  Widget _nudges(List<CompanionNudge> nudges) {
    final fr = _fr;
    return SizedBox(
      height: 118,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: nudges.length,
        separatorBuilder: (context, index) => const SizedBox(width: 10),
        itemBuilder: (context, index) {
          final nudge = nudges[index];
          return Container(
            width: 260,
            padding: const EdgeInsets.fromLTRB(14, 10, 10, 6),
            decoration: BoxDecoration(
              color: AppColors.goldSoft,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(
                color: AppColors.forest.withValues(alpha: 0.15),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  nudge.title,
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w800,
                    color: AppColors.forest,
                    fontSize: 12.5,
                  ),
                ),
                const SizedBox(height: 2),
                Expanded(
                  child: Text(
                    nudge.body,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.manrope(
                      color: AppColors.ink,
                      fontSize: 13,
                      height: 1.3,
                    ),
                  ),
                ),
                Row(
                  children: [
                    if (nudge.prompt.isNotEmpty)
                      TextButton(
                        style: TextButton.styleFrom(
                          visualDensity: VisualDensity.compact,
                        ),
                        onPressed: () => _send(nudge.prompt),
                        child: Text(fr ? 'Demander' : 'Ask'),
                      ),
                    if (nudge.route.startsWith('/'))
                      TextButton(
                        style: TextButton.styleFrom(
                          visualDensity: VisualDensity.compact,
                        ),
                        onPressed: () => _openRoute(nudge.route),
                        child: Text(fr ? 'Ouvrir' : 'Open'),
                      ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  /// Tabs of the bottom bar are switched to; every other screen is pushed so
  /// Back returns to the conversation.
  void _openRoute(String route) {
    const tabs = {'/wallet', '/visits', '/messages', '/medications', '/menu'};
    if (tabs.contains(route)) {
      context.go(route);
    } else {
      context.push(route);
    }
  }

  IconData _actionIcon(String type) {
    switch (type) {
      case 'lab_booking':
        return Icons.science_rounded;
      case 'refill':
        return Icons.local_pharmacy_rounded;
      case 'reminder':
        return Icons.alarm_on_rounded;
      case 'appointment':
      case 'attendance':
        return Icons.event_available_rounded;
      case 'message':
        return Icons.forum_rounded;
      default:
        return Icons.check_circle_outline_rounded;
    }
  }

  Widget _promptChips() {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Wrap(
        spacing: 6,
        runSpacing: 6,
        children: [
          for (final prompt in _prompts(_fr))
            Pressable(
              onTap: () => _send(prompt.label),
              semanticLabel: prompt.label,
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: AppColors.cream,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: AppColors.line),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(prompt.icon, size: 14, color: AppColors.forest),
                    const SizedBox(width: 5),
                    Text(
                      prompt.label,
                      style: GoogleFonts.manrope(
                        fontWeight: FontWeight.w700,
                        fontSize: 12,
                        color: AppColors.ink,
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _emptyState(CompanionState state) {
    final unavailable = state.engine == CompanionEngine.unavailable;
    return FadeSlideIn(
      child: Container(
        margin: const EdgeInsets.only(top: 24),
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: AppColors.cream,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: AppColors.line),
          boxShadow: AppColors.softShadow,
        ),
        child: Column(
          children: [
            Icon(
              unavailable
                  ? Icons.cloud_off_rounded
                  : Icons.auto_awesome_rounded,
              size: 34,
              color: unavailable ? AppColors.ward : AppColors.forest,
            ),
            const SizedBox(height: 12),
            Text(
              unavailable
                  ? (_fr
                        ? 'L\'assistant n\'est pas disponible pour le moment'
                        : 'The assistant is not available right now')
                  : (_fr
                        ? 'Demandez, ou laissez-le agir pour vous'
                        : 'Ask, or let it act for you'),
              textAlign: TextAlign.center,
              style: GoogleFonts.fraunces(
                fontSize: 19,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              unavailable
                  ? (state.error.isEmpty
                      ? (_fr
                            ? 'Le service d\'IA n\'a pas pu répondre. Réessayez dans un instant.'
                            : 'The AI service could not answer. Try again in a moment.')
                      : _localizeError(state.error))
                  : (_fr
                        ? 'Il connaît votre dossier (médicaments, visites, résultats, examens prescrits) et peut réserver un laboratoire, renouveler un médicament près de chez vous, créer un rappel ou écrire à votre médecin. Français ou anglais.'
                        : 'It knows your record (medicines, visits, results, ordered tests) and can book a lab, renew a medicine near you, set a reminder or write to your doctor. English or French.'),
              textAlign: TextAlign.center,
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                height: 1.5,
                fontSize: 13.5,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _trailing(CompanionState state) {
    if (state.busy) return _typing();
    if (state.error.isEmpty) return const SizedBox(height: 4);
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.dangerSoft,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.danger.withValues(alpha: 0.3)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.error_outline_rounded, color: AppColors.danger, size: 18),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _localizeError(state.error),
                  style: GoogleFonts.manrope(
                    color: AppColors.ink,
                    height: 1.4,
                    fontSize: 13,
                  ),
                ),
                const SizedBox(height: 6),
                Pressable(
                  onTap: () => ref.read(companionProvider.notifier).retry(),
                  child: Text(
                    _fr ? 'Réessayer' : 'Try again',
                    style: GoogleFonts.manrope(
                      color: AppColors.forest,
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _typing() {
    return Align(
      alignment: Alignment.centerLeft,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const SambaMark(size: 30, glow: false),
          const SizedBox(width: 8),
          Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
            decoration: BoxDecoration(
              color: AppColors.cream,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: AppColors.line),
            ),
            child: Text(
              _fr ? 'Réflexion…' : 'Thinking…',
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                fontWeight: FontWeight.w600,
                fontSize: 13.5,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _bubble(ChatMessage message) {
    final mine = message.fromPatient;
    return FadeSlideIn(
      offset: 10,
      child: Align(
        alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            if (!mine) ...[
              const SambaMark(size: 30, glow: false),
              const SizedBox(width: 8),
            ],
            Flexible(
              child: Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.symmetric(
                  horizontal: 15,
                  vertical: 13,
                ),
                constraints: const BoxConstraints(maxWidth: 320),
                decoration: BoxDecoration(
                  gradient: mine ? AppColors.heroGradient : null,
                  color: mine ? null : AppColors.cream,
                  borderRadius: BorderRadius.only(
                    topLeft: const Radius.circular(20),
                    topRight: const Radius.circular(20),
                    bottomLeft: Radius.circular(mine ? 20 : 6),
                    bottomRight: Radius.circular(mine ? 6 : 20),
                  ),
                  border: mine ? null : Border.all(color: AppColors.line),
                  boxShadow:
                      mine ? AppColors.forestShadow : AppColors.softShadow,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _CompanionMarkdown(
                      text: message.text,
                      color: mine ? Colors.white : AppColors.ink,
                    ),
                    if (!mine && message.actions.isNotEmpty) ...[
                      const SizedBox(height: 10),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          for (final action in message.actions)
                            ActionChip(
                              avatar: Icon(
                                action.isSuggestion
                                    ? Icons.touch_app_rounded
                                    : _actionIcon(action.type),
                                size: 16,
                                color: AppColors.forest,
                              ),
                              label: Text(
                                action.label,
                                overflow: TextOverflow.ellipsis,
                              ),
                              onPressed: () => action.isSuggestion
                                  ? _send(action.prompt)
                                  : _openRoute(action.route),
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _composer(bool busy) {
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        child: Row(
          children: [
            Expanded(
              child: TextField(
                controller: _input,
                textInputAction: TextInputAction.send,
                onSubmitted: _send,
                decoration: InputDecoration(
                  hintText: _fr
                      ? 'Écrivez ou demandez une action…'
                      : 'Ask a question or for an action…',
                  hintStyle: GoogleFonts.manrope(color: AppColors.muted),
                  filled: true,
                  fillColor: AppColors.cream,
                  prefixIcon:
                      const Icon(Icons.auto_awesome_rounded, size: 20),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Pressable(
              onTap: busy ? null : () => _send(_input.text),
              child: Container(
                width: 54,
                height: 54,
                decoration: BoxDecoration(
                  gradient: AppColors.heroGradient,
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: AppColors.forestShadow,
                ),
                child: const Icon(
                  Icons.send_rounded,
                  color: Colors.white,
                  size: 22,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Report D13: companion answers arrived with `**asterisks**`, `-` bullets and
/// `#` headings. This renders the small markdown subset the model actually
/// emits as real rich text, without pulling in a markdown dependency.
class _CompanionMarkdown extends StatelessWidget {
  const _CompanionMarkdown({required this.text, required this.color});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final lines = text.replaceAll('\r\n', '\n').split('\n');
    final blocks = <Widget>[];
    for (var li = 0; li < lines.length; li++) {
      final line = lines[li].trim();
      if (line.isEmpty) {
        if (blocks.isNotEmpty) blocks.add(const SizedBox(height: 6));
        continue;
      }
      final firstCells = companionTableCells(line);
      if (firstCells != null) {
        final nextLine = li + 1 < lines.length ? lines[li + 1].trim() : '';
        final nextCells = companionTableCells(nextLine);
        final hasSeparator =
            nextCells != null && isCompanionTableSeparator(nextCells);
        if (hasSeparator || (nextLine.isNotEmpty && nextCells != null)) {
          final rows = <List<String>>[firstCells];
          var row = li + 1;
          if (hasSeparator) row += 1;
          while (row < lines.length) {
            final cells = companionTableCells(lines[row].trim());
            if (cells == null ||
                cells.isEmpty ||
                isCompanionTableSeparator(cells)) {
              break;
            }
            rows.add(cells);
            row += 1;
          }
          blocks.add(_table(rows));
          li = row - 1;
          continue;
        }
      }
      final heading = RegExp(r'^#{1,6}\s+').firstMatch(line);
      if (heading != null) {
        blocks.add(
          Padding(
            padding: EdgeInsets.only(top: blocks.isEmpty ? 0 : 4, bottom: 2),
            child: Text(
              line.substring(heading.end),
              style: GoogleFonts.manrope(
                color: color,
                height: 1.35,
                fontSize: 15.5,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        );
        continue;
      }
      final bullet = RegExp(r'^[-*•]\s+').firstMatch(line);
      final numbered = RegExp(r'^(\d+)[.)]\s+').firstMatch(line);
      final marker = bullet != null
          ? '•'
          : (numbered != null ? '${numbered.group(1)}.' : null);
      final content = bullet != null
          ? line.substring(bullet.end)
          : (numbered != null ? line.substring(numbered.end) : line);
      final body = Text.rich(
        TextSpan(children: _inline(content)),
        style: GoogleFonts.manrope(
          color: color,
          height: 1.5,
          fontSize: 14.5,
        ),
      );
      if (marker == null) {
        blocks.add(Padding(padding: const EdgeInsets.only(bottom: 6), child: body));
        continue;
      }
      blocks.add(
        Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: 18,
                child: Text(
                  marker,
                  style: GoogleFonts.manrope(
                    color: color,
                    height: 1.5,
                    fontSize: 14.5,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
              Expanded(child: body),
            ],
          ),
        ),
      );
    }
    while (blocks.isNotEmpty && blocks.last is SizedBox) {
      blocks.removeLast();
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: blocks,
    );
  }

  Widget _table(List<List<String>> rows) {
    var columns = 1;
    for (final row in rows) {
      if (row.length > columns) columns = row.length;
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Table(
          defaultColumnWidth: const IntrinsicColumnWidth(),
          border: TableBorder.all(
            color: color.withValues(alpha: 0.22),
            borderRadius: BorderRadius.circular(8),
          ),
          children: [
            for (var r = 0; r < rows.length; r++)
              TableRow(
                decoration: r == 0
                    ? BoxDecoration(color: color.withValues(alpha: 0.08))
                    : null,
                children: [
                  for (var c = 0; c < columns; c++)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 6,
                      ),
                      child: Text.rich(
                        TextSpan(
                          children: _inline(
                            c < rows[r].length ? rows[r][c] : '',
                          ),
                        ),
                        style: GoogleFonts.manrope(
                          color: color,
                          height: 1.3,
                          fontSize: 12.5,
                          fontWeight:
                              r == 0 ? FontWeight.w800 : FontWeight.w500,
                        ),
                      ),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }

  List<InlineSpan> _inline(String line) {
    final pattern = RegExp(
      r'\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|\*(.+?)\*|_(.+?)_',
    );
    final spans = <InlineSpan>[];
    var last = 0;
    for (final match in pattern.allMatches(line)) {
      if (match.start > last) {
        spans.add(TextSpan(text: line.substring(last, match.start)));
      }
      final bold = match.group(1) ?? match.group(2);
      final code = match.group(3);
      final italic = match.group(4) ?? match.group(5);
      if (bold != null) {
        spans.add(
          TextSpan(
            text: bold,
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
        );
      } else if (code != null) {
        spans.add(
          TextSpan(
            text: code,
            style: TextStyle(
              fontFamily: 'monospace',
              backgroundColor: color.withValues(alpha: 0.08),
            ),
          ),
        );
      } else if (italic != null) {
        spans.add(
          TextSpan(
            text: italic,
            style: const TextStyle(fontStyle: FontStyle.italic),
          ),
        );
      }
      last = match.end;
    }
    if (last < line.length) {
      spans.add(TextSpan(text: line.substring(last)));
    }
    return spans;
  }
}
