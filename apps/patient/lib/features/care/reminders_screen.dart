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
import '../../data/models/care_network.dart';

/// Personal reminders (medicines, tests, anything): sent as push
/// notifications at Douala time. The AI companion can create them too.
class RemindersScreen extends ConsumerStatefulWidget {
  const RemindersScreen({super.key, this.initialText});

  final String? initialText;

  @override
  ConsumerState<RemindersScreen> createState() => _RemindersScreenState();
}

class _RemindersScreenState extends ConsumerState<RemindersScreen> {
  late final TextEditingController _text;
  TimeOfDay _time = const TimeOfDay(hour: 8, minute: 0);
  var _daily = true;
  DateTime? _date;
  List<PatientReminder> _reminders = const [];
  var _loading = true;
  var _saving = false;
  String? _error;

  bool get _fr => Localizations.localeOf(context).languageCode == 'fr';

  @override
  void initState() {
    super.initState();
    _text = TextEditingController(text: widget.initialText ?? '');
    _load();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  String _two(int value) => value.toString().padLeft(2, '0');

  Future<void> _load() async {
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      final list = await api.reminders();
      if (!mounted) return;
      setState(() {
        _reminders = list;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _pickTime() async {
    final picked = await showTimePicker(context: context, initialTime: _time);
    if (picked != null && mounted) setState(() => _time = picked);
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 365)),
      initialDate: _date ?? now,
    );
    if (picked != null && mounted) setState(() => _date = picked);
  }

  Future<void> _save() async {
    final text = _text.text.trim();
    final fr = _fr;
    if (text.length < 2) {
      setState(() => _error = fr ? 'Dites à quoi sert le rappel.' : 'Say what the reminder is for.');
      return;
    }
    if (!_daily && _date == null) {
      setState(() => _error = fr ? 'Choisissez la date.' : 'Choose the date.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    final date = _date;
    try {
      await api.createReminder(
        text: text,
        time: '${_two(_time.hour)}:${_two(_time.minute)}',
        repeat: _daily ? 'daily' : 'once',
        date: !_daily && date != null
            ? '${date.year}-${_two(date.month)}-${_two(date.day)}'
            : '',
        kind: 'medication',
      );
      if (!mounted) return;
      _text.clear();
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(fr ? 'Rappel enregistré.' : 'Reminder saved.')),
      );
      await ref.read(walletProvider.notifier).refreshFromApi();
      await _load();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _delete(PatientReminder reminder) async {
    final fr = _fr;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(fr ? 'Supprimer ce rappel ?' : 'Delete this reminder?'),
        content: Text(reminder.text),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(fr ? 'Garder' : 'Keep it'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: Text(fr ? 'Supprimer' : 'Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    final api = ref.read(walletProvider.notifier).apiForCompanion;
    try {
      await api.deleteReminder(reminder.id);
      await ref.read(walletProvider.notifier).refreshFromApi();
      await _load();
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = context.l10n.friendlyError(error));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fr = _fr;
    final date = _date;
    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 110),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: fr ? 'Rappels' : 'Reminders',
                  subtitle: fr
                      ? 'Une notification à l\'heure de Douala. Votre assistant peut aussi en créer.'
                      : 'A notification at Douala time. Your assistant can set them too.',
                  onBack: () => context.canPop()
                      ? context.pop()
                      : context.go('/medications'),
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: 10),
                ErrorBanner(message: _error!, hint: l10n.errorBannerHint),
              ],
              const SizedBox(height: 14),
              SambaCard(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    TextField(
                      controller: _text,
                      maxLength: 140,
                      decoration: InputDecoration(
                        labelText: fr ? 'Rappel' : 'Reminder',
                        hintText: fr ? 'Prendre Amlodipine 5 mg' : 'Take Amlodipine 5 mg',
                      ),
                    ),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        ChoiceChip(
                          label: Text(fr ? 'Chaque jour' : 'Every day'),
                          selected: _daily,
                          onSelected: (_) => setState(() => _daily = true),
                        ),
                        ChoiceChip(
                          label: Text(fr ? 'Une fois' : 'Once'),
                          selected: !_daily,
                          onSelected: (_) => setState(() => _daily = false),
                        ),
                        ActionChip(
                          avatar: const Icon(Icons.schedule_rounded, size: 18),
                          label: Text('${_two(_time.hour)}:${_two(_time.minute)}'),
                          onPressed: _pickTime,
                        ),
                        if (!_daily)
                          ActionChip(
                            avatar: const Icon(Icons.event_rounded, size: 18),
                            label: Text(
                              date == null
                                  ? 'Date'
                                  : DateFormat('d MMM yyyy', fr ? 'fr' : 'en').format(date),
                            ),
                            onPressed: _pickDate,
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      onPressed: _saving ? null : _save,
                      icon: const Icon(Icons.alarm_add_rounded),
                      label: Text(fr ? 'Ajouter le rappel' : 'Add reminder'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),
              SectionLabel(fr ? 'Mes rappels' : 'My reminders'),
              const SizedBox(height: 8),
              if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 24),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_reminders.isEmpty)
                SambaCard(
                  child: Text(
                    fr ? 'Aucun rappel pour l\'instant.' : 'No reminders yet.',
                    style: GoogleFonts.manrope(color: AppColors.muted),
                  ),
                )
              else
                for (final reminder in _reminders)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: SambaCard(
                      padding: const EdgeInsets.fromLTRB(16, 10, 6, 10),
                      child: Row(
                        children: [
                          const Icon(Icons.alarm_rounded, color: AppColors.forest),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  reminder.text,
                                  style: GoogleFonts.manrope(fontWeight: FontWeight.w800),
                                ),
                                Text(
                                  [
                                    reminder.time,
                                    reminder.daily
                                        ? (fr ? 'chaque jour' : 'every day')
                                        : reminder.date,
                                    if (reminder.fromCompanion)
                                      fr ? 'créé par l\'assistant' : 'set by the assistant',
                                  ].join(' · '),
                                  style: GoogleFonts.manrope(
                                    color: AppColors.muted,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            tooltip: fr ? 'Supprimer' : 'Delete',
                            onPressed: () => _delete(reminder),
                            icon: const Icon(Icons.delete_outline_rounded),
                          ),
                        ],
                      ),
                    ),
                  ),
            ],
          ),
        ),
      ),
    );
  }
}
