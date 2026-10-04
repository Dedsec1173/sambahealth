import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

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
    final wallet = ref.watch(walletProvider);
    final patient = ref.watch(patientProvider);
    final activeGrants =
        wallet.grants.where((item) => item.status == ConsentStatus.active).toList();

    return Scaffold(
      floatingActionButtonLocation: FloatingActionButtonLocation.endFloat,
      floatingActionButton: Padding(
        padding: const EdgeInsets.only(bottom: 88),
        child: FloatingActionButton.extended(
          onPressed: () => _shareWithDoctor(context, ref),
          icon: const Icon(Icons.qr_code_2_rounded),
          label: const Text('Share with doctor'),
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
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 140),
              children: [
                const FadeSlideIn(
                  child: ScreenTitle(
                    title: 'Access',
                    subtitle:
                        'Generate a share code for your doctor, then show or copy it in the clinic.',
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
                          'Share with my doctor',
                          style: GoogleFonts.fraunces(
                            fontSize: 22,
                            fontWeight: FontWeight.w600,
                            color: AppColors.ink,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          'Creates a Doctor access code your clinician pastes in the provider portal to open a care relationship.',
                          style: GoogleFonts.manrope(
                            color: AppColors.muted,
                            height: 1.45,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          'Your phone on file: ${patient.phone}',
                          style: GoogleFonts.manrope(
                            color: AppColors.forest,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: 16),
                        FilledButton.icon(
                          onPressed: () => _shareWithDoctor(context, ref),
                          icon: const Icon(Icons.medical_services_rounded, size: 20),
                          label: const Text('Generate doctor share code'),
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
                        'No active share codes yet. Tap Generate doctor share code, then give the code to your clinician.',
                        style: GoogleFonts.manrope(
                          color: AppColors.muted,
                          height: 1.5,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  )
                else
                  const SectionLabel('Active share codes'),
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
                const SectionLabel('Access log'),
                const SizedBox(height: 10),
                if (wallet.logs.isEmpty)
                  Text(
                    'Access events will appear here when a clinician uses your code.',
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
    final until = DateFormat('d MMM yyyy').format(grant.expiresAt);
    final offline = ref.watch(sessionProvider).offline;
    final active = grant.status == ConsentStatus.active;
    final (label, color, bg, icon) = switch (grant.status) {
      ConsentStatus.active => (
          'Active',
          AppColors.forest,
          AppColors.mintSoft,
          Icons.check_circle_rounded
        ),
      ConsentStatus.expired => (
          'Expired',
          AppColors.clay,
          AppColors.claySoft,
          Icons.hourglass_bottom_rounded
        ),
      ConsentStatus.revoked => (
          'Revoked',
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
                      grant.role,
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
                'Valid until $until',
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
                    'SHARE CODE',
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
              label: const Text('Show QR / share code'),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () {
                Clipboard.setData(ClipboardData(text: grant.shareCode));
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('Copied: ${grant.shareCode}')),
                );
              },
              icon: const Icon(Icons.copy_rounded, size: 18),
              label: const Text('Copy share code'),
            ),
          ],
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: TextButton.icon(
              onPressed: () {
                final notifier = ref.read(walletProvider.notifier);
                if (active) {
                  notifier.revoke(grant.id, offline: offline);
                } else {
                  notifier.renew(grant.id, offline: offline);
                }
              },
              icon: Icon(
                active ? Icons.block_rounded : Icons.refresh_rounded,
                size: 19,
              ),
              label: Text(active ? 'Revoke access' : 'Renew for 90 days'),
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
    final when = DateFormat('d MMM HH:mm').format(log.at);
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
                  log.action,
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
              'Queued',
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
  final offline = ref.read(sessionProvider).offline;
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (context) => const Center(child: CircularProgressIndicator()),
  );
  try {
    final grant = await ref.read(walletProvider.notifier).grant(
          providerName: 'My doctor',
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
