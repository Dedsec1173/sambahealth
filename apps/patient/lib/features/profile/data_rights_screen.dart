import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/platform/export_saver.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';

/// Patient self-service for the data rights promised by the privacy policy.
class DataRightsScreen extends ConsumerStatefulWidget {
  const DataRightsScreen({super.key});

  @override
  ConsumerState<DataRightsScreen> createState() => _DataRightsScreenState();
}

class _DataRightsScreenState extends ConsumerState<DataRightsScreen> {
  var _busy = false;
  String? _error;
  String? _notice;

  Future<void> _export(String format) async {
    setState(() {
      _busy = true;
      _error = null;
      _notice = null;
    });
    try {
      final file = await ref
          .read(walletProvider.notifier)
          .exportPatientData(format: format);
      final downloaded = await saveExportFile(
        filename: file.filename,
        content: file.body,
        mimeType: file.contentType,
      );
      if (!mounted) return;
      setState(() {
        _busy = false;
        _notice = downloaded
            ? context.l10n.dataExportSaved
            : context.l10n.dataExportCopied;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  Future<void> _deleteAccount() async {
    final pin = await showDialog<String>(
      context: context,
      builder: (context) => const _DeleteAccountDialog(),
    );
    if (pin == null || !mounted) return;

    final l10n = context.l10n;
    final messenger = ScaffoldMessenger.of(context);
    setState(() {
      _busy = true;
      _error = null;
      _notice = null;
    });
    try {
      await ref.read(sessionProvider.notifier).deleteAccount(pin: pin);
      messenger.showSnackBar(SnackBar(content: Text(l10n.dataDeleteSuccess)));
      if (!mounted) return;
      context.go('/login');
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = context.l10n.friendlyError(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 40),
            children: [
              FadeSlideIn(
                child: ScreenHeader(
                  title: l10n.dataRightsTitle,
                  subtitle: l10n.dataRightsSubtitle,
                  onBack: () =>
                      context.canPop() ? context.pop() : context.go('/profile'),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(
                child: SambaCard(
                  accent: AppColors.mint,
                  child: Text(
                    l10n.dataRightsIntro,
                    style: GoogleFonts.manrope(
                      color: AppColors.ink,
                      height: 1.55,
                      fontSize: 14.5,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(
                order: 1,
                child: SambaCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const IconTile(
                            icon: Icons.download_rounded,
                            tint: AppColors.mintSoft,
                            color: AppColors.forest,
                            size: 40,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  l10n.dataExportTitle,
                                  style: GoogleFonts.manrope(
                                    fontWeight: FontWeight.w800,
                                    color: AppColors.ink,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  l10n.dataExportBody,
                                  style: GoogleFonts.manrope(
                                    color: AppColors.muted,
                                    height: 1.4,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),
                      Wrap(
                        spacing: 10,
                        runSpacing: 10,
                        children: [
                          FilledButton.tonalIcon(
                            onPressed: _busy ? null : () => _export('json'),
                            icon: const Icon(
                              Icons.data_object_rounded,
                              size: 19,
                            ),
                            label: Text(l10n.dataExportJson),
                          ),
                          OutlinedButton.icon(
                            onPressed: _busy ? null : () => _export('text'),
                            icon: const Icon(
                              Icons.description_outlined,
                              size: 19,
                            ),
                            label: Text(l10n.dataExportText),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Text(
                        l10n.dataExportCopyHint,
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.35,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 14),
              FadeSlideIn(
                order: 2,
                child: SambaCard(
                  accent: AppColors.danger,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          const IconTile(
                            icon: Icons.delete_forever_rounded,
                            tint: AppColors.dangerSoft,
                            color: AppColors.danger,
                            size: 40,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Text(
                              l10n.dataDeleteTitle,
                              style: GoogleFonts.manrope(
                                fontWeight: FontWeight.w800,
                                color: AppColors.danger,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Text(
                        l10n.dataDeleteBody,
                        style: GoogleFonts.manrope(
                          color: AppColors.ink,
                          height: 1.5,
                          fontSize: 13.5,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        l10n.dataDeleteHold,
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.4,
                          fontSize: 12.5,
                        ),
                      ),
                      const SizedBox(height: 14),
                      FilledButton.icon(
                        style: FilledButton.styleFrom(
                          backgroundColor: AppColors.danger,
                          foregroundColor: Colors.white,
                        ),
                        onPressed: _busy ? null : _deleteAccount,
                        icon: const Icon(
                          Icons.delete_outline_rounded,
                          size: 19,
                        ),
                        label: Text(l10n.dataDeleteAction),
                      ),
                    ],
                  ),
                ),
              ),
              if (_busy) ...[
                const SizedBox(height: 14),
                Row(
                  children: [
                    const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
                    const SizedBox(width: 10),
                    Text(
                      l10n.dataWorking,
                      style: GoogleFonts.manrope(
                        color: AppColors.muted,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ],
              if (_notice != null) ...[
                const SizedBox(height: 14),
                Text(
                  _notice!,
                  style: GoogleFonts.manrope(
                    color: AppColors.forest,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
              if (_error != null) ...[
                const SizedBox(height: 14),
                Text(
                  _error!,
                  style: GoogleFonts.manrope(
                    color: AppColors.danger,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _DeleteAccountDialog extends StatefulWidget {
  const _DeleteAccountDialog();

  @override
  State<_DeleteAccountDialog> createState() => _DeleteAccountDialogState();
}

class _DeleteAccountDialogState extends State<_DeleteAccountDialog> {
  final _confirmation = TextEditingController();
  final _pin = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _confirmation.dispose();
    _pin.dispose();
    super.dispose();
  }

  void _submit() {
    final l10n = context.l10n;
    if (_confirmation.text.trim().toUpperCase() != 'DELETE') {
      setState(() => _error = l10n.dataDeleteConfirmError);
      return;
    }
    final pin = _pin.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(pin)) {
      setState(() => _error = l10n.dataDeletePinError);
      return;
    }
    Navigator.of(context).pop(pin);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return AlertDialog(
      backgroundColor: AppColors.cream,
      title: Text(
        l10n.dataDeleteTitle,
        style: GoogleFonts.fraunces(
          fontWeight: FontWeight.w600,
          color: AppColors.ink,
        ),
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              l10n.dataDeleteBody,
              style: GoogleFonts.manrope(
                color: AppColors.muted,
                height: 1.45,
                fontSize: 13,
              ),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _confirmation,
              textCapitalization: TextCapitalization.characters,
              decoration: InputDecoration(
                labelText: l10n.dataDeleteConfirmLabel,
                prefixIcon: const Icon(Icons.keyboard_rounded),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _pin,
              keyboardType: TextInputType.number,
              obscureText: true,
              maxLength: 6,
              decoration: InputDecoration(
                labelText: l10n.dataDeletePinLabel,
                prefixIcon: const Icon(Icons.lock_outline_rounded),
                counterText: '',
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 4),
              Text(
                _error!,
                style: GoogleFonts.manrope(
                  color: AppColors.danger,
                  fontWeight: FontWeight.w700,
                  fontSize: 12.5,
                ),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.dataDeleteCancel),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: AppColors.danger,
            foregroundColor: Colors.white,
          ),
          onPressed: _submit,
          child: Text(l10n.dataDeleteConfirmButton),
        ),
      ],
    );
  }
}
