import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/l10n/l10n_ext.dart';
import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';
import 'share_code_sheet.dart';

class ConsentScreen extends ConsumerWidget {
  const ConsentScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final wallet = ref.watch(walletProvider);
    final patient = ref.watch(patientProvider);
    final activeGrants =
        wallet.grants.where((item) => item.status == ConsentStatus.active).toList();

    return Scaffold(
      floatingActionButtonLocation: FloatingActionButtonLocation.endFloat,
      floatingActionButton: Padding(
        padding: const EdgeInsets.only(bottom: 88),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            FloatingActionButton.extended(
              heroTag: 'grant-access',
              onPressed: () => _openGrantSheet(context, ref),
              icon: const Icon(Icons.add_rounded),
              label: Text(l10n.consentGrantAccess),
            ),
            const SizedBox(height: 10),
            FloatingActionButton.extended(
              heroTag: 'share-doctor',
              backgroundColor: AppColors.mint,
              foregroundColor: AppColors.forest,
              onPressed: () => _shareWithDoctor(context, ref),
              icon: const Icon(Icons.qr_code_2_rounded),
              label: Text(l10n.consentShareWithDoctor),
            ),
          ],
        ),
      ),
      body: SambaBackground(
        child: SafeArea(
          bottom: false,
          child: RefreshIndicator(
            color: AppColors.forest,
            backgroundColor: AppColors.cream,
            onRefresh: () => ref.read(walletProvider.notifier).refreshFromApi(),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 190),
              children: [
                FadeSlideIn(
                  child: ScreenTitle(
                    title: l10n.consentTitle,
                    subtitle: l10n.consentSubtitle,
                  ),
                ),
                const SizedBox(height: 16),
                FadeSlideIn(
                  order: 1,
                  child: SambaCard(
                    padding: const EdgeInsets.all(18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l10n.consentCardTitle,
                          style: GoogleFonts.fraunces(
                            fontSize: 22,
                            fontWeight: FontWeight.w600,
                            color: AppColors.ink,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          l10n.consentCardBody,
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            height: 1.45,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          l10n.consentPhoneOnFile(patient.phone),
                          style: GoogleFonts.manrope(
                            color: AppColors.forest,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 16),
                        FilledButton.icon(
                          onPressed: () => _openGrantSheet(context, ref),
                          icon: const Icon(Icons.key_rounded, size: 20),
                          label: Text(l10n.consentGrantAccess),
                        ),
                        const SizedBox(height: 8),
                        OutlinedButton.icon(
                          onPressed: () => _shareWithDoctor(context, ref),
                          icon: const Icon(Icons.medical_services_rounded, size: 20),
                          label: Text(l10n.consentQuickShare),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 18),
                if (activeGrants.isEmpty)
                  FadeSlideIn(
                    order: 2,
                    child: SambaCard(
                      child: Text(
                        l10n.consentEmpty,
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  )
                else
                  SectionLabel(l10n.consentActive),
                const SizedBox(height: 10),
                for (var i = 0; i < wallet.grants.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: FadeSlideIn(
                      order: 3 + i,
                      child: _ConsentCard(grant: wallet.grants[i]),
                    ),
                  ),
                const SizedBox(height: 10),
                SectionLabel(l10n.consentAccessLog),
                const SizedBox(height: 10),
                if (wallet.logs.isEmpty)
                  Text(
                    l10n.consentLogEmpty,
                    style: GoogleFonts.manrope(color: AppColors.muted),
                  ),
                for (final log in wallet.logs)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: _LogTile(log: log),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ConsentCard extends ConsumerWidget {
  const _ConsentCard({required this.grant});

  final AccessGrant grant;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = context.l10n;
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final until = DateFormat(
      'd MMM yyyy',
      fr ? 'fr' : 'en',
    ).format(doualaDisplay(grant.expiresAt));
    final offline = ref.watch(sessionProvider).offline;
    final active = grant.status == ConsentStatus.active;
    final (label, color, bg, icon) = switch (grant.status) {
      ConsentStatus.active => (
          l10n.consentStatusActive,
          AppColors.forest,
          AppColors.mintSoft,
          Icons.check_circle_rounded
        ),
      ConsentStatus.expired => (
          l10n.consentStatusExpired,
          AppColors.clay,
          AppColors.claySoft,
          Icons.hourglass_bottom_rounded
        ),
      ConsentStatus.revoked => (
          l10n.consentStatusRevoked,
          AppColors.danger,
          AppColors.dangerSoft,
          Icons.block_rounded
        ),
    };

    final roleIcon = switch (grant.role) {
      'Pharmacist' => Icons.medication_rounded,
      'Laboratory' => Icons.biotech_rounded,
      _ => Icons.medical_services_rounded,
    };

    return SambaCard(
      accent: color,
      padding: const EdgeInsets.fromLTRB(24, 18, 18, 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              IconTile(icon: roleIcon, tint: bg, color: color, size: 44),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      grant.providerName,
                      style: GoogleFonts.manrope(
                        fontWeight: FontWeight.w800,
                        fontSize: 16.5,
                        color: AppColors.ink,
                      ),
                    ),
                    Text(
                      l10n.roleLabel(grant.role),
                      style: GoogleFonts.manrope(
                        color: AppColors.muted,
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 6,
                ),
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: color.withValues(alpha: 0.2)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(icon, size: 13, color: color),
                    const SizedBox(width: 5),
                    Text(
                      label,
                      style: GoogleFonts.manrope(
                        color: color,
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Text(
            grant.scope,
            style: GoogleFonts.manrope(height: 1.45, fontSize: 14.5),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(
                Icons.schedule_rounded,
                size: 14,
                color: AppColors.muted,
              ),
              const SizedBox(width: 6),
              Text(
                l10n.consentValidUntil(until),
                style: GoogleFonts.manrope(
                  color: AppColors.muted,
                  fontWeight: FontWeight.w700,
                  fontSize: 13,
                ),
              ),
            ],
          ),
          if (grant.shareCode.isNotEmpty && active) ...[
            const SizedBox(height: 14),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.mintSoft,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.forest.withValues(alpha: 0.15)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l10n.consentShareCodeLabel,
                    style: GoogleFonts.manrope(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.12,
                      color: AppColors.forest,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    grant.shareCode,
                    style: GoogleFonts.manrope(
                      fontSize: 22,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.8,
                      color: AppColors.forestDeep,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            FilledButton.icon(
              onPressed: () => showShareCodeSheet(context, grant),
              icon: const Icon(Icons.qr_code_2_rounded, size: 20),
              label: Text(l10n.consentShowCode),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: grant.shareCode));
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(l10n.consentCopied(grant.shareCode))),
                );
              },
              icon: const Icon(Icons.copy_rounded, size: 18),
              label: Text(l10n.consentCopyCode),
            ),
          ],
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: TextButton.icon(
              onPressed: () async {
                final notifier = ref.read(walletProvider.notifier);
                if (!active) {
                  notifier.renew(grant.id, offline: offline);
                  return;
                }
                // Report D7: revoking is destructive and one mis-tap used to
                // close a clinician's access, so name the provider first.
                final confirmed = await showDialog<bool>(
                  context: context,
                  builder: (dialogContext) => AlertDialog(
                    title: Text(l10n.consentRevokeTitle(grant.providerName)),
                    content: Text(l10n.consentRevokeBody(grant.providerName)),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.of(dialogContext).pop(false),
                        child: Text(l10n.consentKeepAccess),
                      ),
                      FilledButton(
                        onPressed: () => Navigator.of(dialogContext).pop(true),
                        child: Text(l10n.consentRevoke),
                      ),
                    ],
                  ),
                );
                if (confirmed != true || !context.mounted) return;
                notifier.revoke(grant.id, offline: offline);
              },
              icon: Icon(
                active ? Icons.block_rounded : Icons.refresh_rounded,
                size: 19,
              ),
              label: Text(active ? l10n.consentRevokeAccess : l10n.consentRenew),
            ),
          ),
        ],
      ),
    );
  }
}

class _LogTile extends StatelessWidget {
  const _LogTile({required this.log});

  final AccessLog log;

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final when = DateFormat(
      'd MMM HH:mm',
      fr ? 'fr' : 'en',
    ).format(doualaDisplay(log.at));
    return SambaCard(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      child: Row(
        children: [
          IconTile(
            icon: log.pending
                ? Icons.hourglass_top_rounded
                : Icons.verified_rounded,
            tint: log.pending ? AppColors.claySoft : AppColors.mintSoft,
            color: log.pending ? AppColors.clay : AppColors.forest,
            size: 40,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.logAction(log.action),
                  style: GoogleFonts.manrope(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  '${log.actor} · $when',
                  style: GoogleFonts.manrope(
                    color: AppColors.muted,
                    fontSize: 12.5,
                  ),
                ),
              ],
            ),
          ),
          if (log.pending)
            Text(
              l10n.consentQueued,
              style: GoogleFonts.manrope(
                color: AppColors.clay,
                fontWeight: FontWeight.w800,
                fontSize: 12,
              ),
            ),
        ],
      ),
    );
  }
}

Future<void> _shareWithDoctor(BuildContext context, WidgetRef ref) async {
  final fr = Localizations.localeOf(context).languageCode == 'fr';
  final nameCtl = TextEditingController();
  final doctorName = await showDialog<String>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      title: Text(
        fr ? 'Partager avec un médecin' : 'Share with a doctor',
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            fr
                ? 'Entrez le nom du médecin. Un accès de 30 jours sera créé avec un code de partage.'
                : 'Enter the doctor\'s name. A 30-day access will be created with a share code.',
          ),
          const SizedBox(height: 12),
          TextField(
            controller: nameCtl,
            decoration: InputDecoration(
              labelText: fr ? 'Nom du médecin' : 'Doctor name',
            ),
            autofocus: true,
            textCapitalization: TextCapitalization.words,
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(null),
          child: Text(fr ? 'Annuler' : 'Cancel'),
        ),
        FilledButton(
          onPressed: () {
            final name = nameCtl.text.trim();
            if (name.isNotEmpty) Navigator.of(dialogContext).pop(name);
          },
          child: Text(fr ? 'Partager' : 'Share'),
        ),
      ],
    ),
  );
  nameCtl.dispose();
  if (doctorName == null || doctorName.isEmpty || !context.mounted) return;
  final offline = ref.read(sessionProvider).offline;
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (context) => const Center(child: CircularProgressIndicator()),
  );
  try {
    final grant = await ref.read(walletProvider.notifier).grant(
          providerName: doctorName,
          role: 'Doctor',
          scope: 'Record, prescriptions, labs',
          days: 30,
          offline: offline,
        );
    if (!context.mounted) return;
    Navigator.of(context).pop();
    await showShareCodeSheet(context, grant);
  } catch (error) {
    if (!context.mounted) return;
    Navigator.of(context).pop();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('$error'.replaceFirst('Exception: ', ''))),
    );
  }
}

Future<void> _openGrantSheet(BuildContext context, WidgetRef ref) async {
  final grant = await showModalBottomSheet<AccessGrant>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    backgroundColor: AppColors.cream,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(30)),
    ),
    builder: (context) => _GrantSheet(ref: ref),
  );
  if (grant == null || !context.mounted) return;
  await showShareCodeSheet(context, grant);
}

class _GrantSheet extends StatefulWidget {
  const _GrantSheet({required this.ref});

  final WidgetRef ref;

  @override
  State<_GrantSheet> createState() => _GrantSheetState();
}

class _GrantSheetState extends State<_GrantSheet> {
  final _name = TextEditingController();
  final _scope = TextEditingController(text: 'Record, prescriptions, labs');
  var _role = 'Doctor';
  var _days = 30;
  var _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _scope.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    if (_name.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Entrez le nom du prestataire')),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      final offline = widget.ref.read(sessionProvider).offline;
      final grant = await widget.ref.read(walletProvider.notifier).grant(
            providerName: _name.text.trim(),
            role: _role,
            scope: _scope.text.trim().isEmpty ? 'Record' : _scope.text.trim(),
            days: _days,
            offline: offline,
          );
      if (!mounted) return;
      Navigator.of(context).pop(grant);
    } catch (error) {
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('$error'.replaceFirst('Exception: ', ''))),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        bottom: MediaQuery.viewInsetsOf(context).bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const IconTile(
                icon: Icons.key_rounded,
                tint: AppColors.claySoft,
                color: AppColors.clay,
                size: 42,
              ),
              const SizedBox(width: 12),
              Text(
                l10n.consentGrantTitle,
                style: GoogleFonts.fraunces(
                  fontSize: 23,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            l10n.consentGrantIntro,
            style: GoogleFonts.manrope(
              color: AppColors.muted,
              height: 1.45,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 18),
          TextField(
            controller: _name,
            decoration: InputDecoration(
              labelText: l10n.consentProviderName,
              prefixIcon: const Icon(Icons.storefront_rounded),
            ),
          ),
          const SizedBox(height: 14),
          SectionLabel(l10n.consentRole),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              for (final item in const ['Doctor', 'Pharmacist', 'Laboratory'])
                ChoiceChip(
                  label: Text(l10n.roleLabel(item)),
                  selected: _role == item,
                  onSelected: (_) => setState(() => _role = item),
                ),
            ],
          ),
          const SizedBox(height: 14),
          SectionLabel(l10n.consentDuration),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              for (final item in const [7, 30, 90])
                ChoiceChip(
                  label: Text(l10n.consentDays(item)),
                  selected: _days == item,
                  onSelected: (_) => setState(() => _days = item),
                ),
            ],
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _scope,
            decoration: InputDecoration(
              labelText: l10n.consentScope,
              prefixIcon: const Icon(Icons.visibility_rounded),
            ),
          ),
          const SizedBox(height: 18),
          FilledButton.icon(
            onPressed: _busy ? null : _submit,
            icon: _busy
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.qr_code_2_rounded, size: 20),
            label: Text(_busy ? l10n.consentCreating : l10n.consentGenerate),
          ),
        ],
      ),
    );
  }
}
