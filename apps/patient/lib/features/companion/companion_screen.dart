import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../data/models/models.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';

class CompanionScreen extends ConsumerStatefulWidget {
  const CompanionScreen({super.key});

  @override
  ConsumerState<CompanionScreen> createState() => _CompanionScreenState();
}

class _CompanionScreenState extends ConsumerState<CompanionScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();

  static const _prompts = [
    (label: 'Explain my last visit', icon: Icons.history_rounded),
    (label: 'What do my lab results mean?', icon: Icons.biotech_rounded),
    (label: 'What medicines am I on?', icon: Icons.medication_rounded),
    (label: 'When is my next appointment?', icon: Icons.event_rounded),
  ];

  @override
  void initState() {
    super.initState();
    // Load the persisted conversation + the honest engine status.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) ref.read(companionProvider.notifier).open();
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
        title: const Text('Start a new conversation?'),
        content: const Text(
          'This clears the assistant conversation saved on the server. Your medical record is not affected.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Clear'),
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

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: Column(
            children: [
              _header(state),
              const SizedBox(height: 12),
              _promptChips(),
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

  Widget _header(CompanionState state) {
    final (label, color, live) = switch (state.engine) {
      CompanionEngine.live => ('AI · live', AppColors.leaf, true),
      CompanionEngine.unavailable => ('AI · unavailable', AppColors.ward, false),
      CompanionEngine.unknown => ('Checking…', AppColors.muted, false),
    };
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
                        'AI companion',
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
                  tooltip: 'New conversation',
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
                      'Explanation tool. It does not diagnose, does not change treatment, and does not replace a health professional.',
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

  Widget _promptChips() {
    return SizedBox(
      height: 40,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        children: [
          for (final prompt in _prompts)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Pressable(
                onTap: () => _send(prompt.label),
                semanticLabel: prompt.label,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 9,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.cream,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: AppColors.line),
                    boxShadow: AppColors.softShadow,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(prompt.icon, size: 16, color: AppColors.forest),
                      const SizedBox(width: 7),
                      Text(
                        prompt.label,
                        style: GoogleFonts.manrope(
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                          color: AppColors.ink,
                        ),
                      ),
                    ],
                  ),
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
                  ? 'The assistant is not available right now'
                  : 'Ask about your own record',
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
                      ? 'The AI service could not answer. Try again in a moment.'
                      : state.error)
                  : 'Every answer is generated live from your Samba Health record — your medicines, visits, results and next appointment. Nothing here is a prepared script.',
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
                  state.error,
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
                    'Try again',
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
              'Thinking…',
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
                child: _CompanionMarkdown(
                  text: message.text,
                  color: mine ? Colors.white : AppColors.ink,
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
                  hintText: 'Ask a question about your record',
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
    for (final raw in lines) {
      final line = raw.trim();
      if (line.isEmpty) {
        if (blocks.isNotEmpty) blocks.add(const SizedBox(height: 6));
        continue;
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
