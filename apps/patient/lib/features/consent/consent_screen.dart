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

    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _openGrantSheet(context, ref),
        icon: const Icon(Icons.add_rounded),
        label: const Text('Grant access'),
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
              padding: const EdgeInsets.fromLTRB(20, 10, 20, 110),
              children: [
                const FadeSlideIn(
                  child: ScreenTitle(
                    title: 'Consent',
                    subtitle:
                        'You control who reads your record, for what purpose, and until when.',
                  ),
                ),
                const SizedBox(height: 16),
                FadeSlideIn(
                  order: 1,
                  child: SambaCard(
                    padding: const EdgeInsets.all(16),
                    child: Row(
                      children: [
                        const IconTile(
                          icon: Icons.verified_user_rounded,
                          tint: AppColors.mintSoft,
                          color: AppColors.forest,
                          size: 42,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            'A share code is presented at the pharmacy or the laboratory. Every access is written to the log below.',
                            style: GoogleFonts.manrope(
                              fontSize: 13,
                              height: 1.45,
                              color: AppColors.muted,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 18),
                for (var i = 0; i < wallet.grants.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: FadeSlideIn(
                      order: 2 + i,
                      child: _ConsentCard(grant: wallet.grants[i]),
                    ),
                  ),
                const SizedBox(height: 10),
                const SectionLabel('Access log'),
                const SizedBox(height: 10),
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
            FilledButton.tonalIcon(
              onPressed: () => showShareCodeSheet(context, grant),
              icon: const Icon(Icons.qr_code_2_rounded, size: 20),
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.mint,
                foregroundColor: AppColors.forest,
              ),
              label: const Text('Present at counter'),
            ),
            const SizedBox(height: 8),
            Pressable(
              onTap: () {
                Clipboard.setData(ClipboardData(text: grant.shareCode));
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text('Copied: ${grant.shareCode}')),
                );
              },
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                decoration: BoxDecoration(
                  color: AppColors.infoSoft,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: AppColors.info.withValues(alpha: 0.15),
                  ),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.tag_rounded,
                      size: 16,
                      color: AppColors.info,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        grant.shareCode,
                        style: GoogleFonts.manrope(
                          fontWeight: FontWeight.w800,
                          color: AppColors.info,
                          letterSpacing: 0.4,
                        ),
                      ),
                    ),
                    const Icon(
                      Icons.copy_rounded,
                      size: 16,
                      color: AppColors.info,
                    ),
                  ],
                ),
              ),
            ),
          ],
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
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
              label: Text(active ? 'Revoke' : 'Renew for 90 days'),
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
                  '${log.actor}  •  $when',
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
  final _name = TextEditingController(text: 'Dr. Samuel Nkomo');
  final _scope = TextEditingController(text: 'Record, prescriptions, labs');
  var _role = 'Doctor';
  var _days = 7;

  @override
  void dispose() {
    _name.dispose();
    _scope.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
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
                'Grant access',
                style: GoogleFonts.fraunces(
                  fontSize: 23,
                  fontWeight: FontWeight.w600,
                  color: AppColors.ink,
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          TextField(
            controller: _name,
            decoration: const InputDecoration(
              labelText: 'Provider',
              prefixIcon: Icon(Icons.storefront_rounded),
            ),
          ),
          const SizedBox(height: 14),
          const SectionLabel('Role'),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              for (final item in const ['Doctor', 'Pharmacist', 'Laboratory'])
                ChoiceChip(
                  label: Text(item),
                  selected: _role == item,
                  onSelected: (_) => setState(() => _role = item),
                ),
            ],
          ),
          const SizedBox(height: 14),
          const SectionLabel('Duration'),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            children: [
              for (final item in const [7, 30, 90])
                ChoiceChip(
                  label: Text('$item days'),
                  selected: _days == item,
                  onSelected: (_) => setState(() => _days = item),
                ),
            ],
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _scope,
            decoration: const InputDecoration(
              labelText: 'Scope',
              prefixIcon: Icon(Icons.visibility_rounded),
            ),
          ),
          const SizedBox(height: 18),
          FilledButton.icon(
            onPressed: () {
              final offline = widget.ref.read(sessionProvider).offline;
              final grant = widget.ref.read(walletProvider.notifier).grant(
                    providerName: _name.text.trim(),
                    role: _role,
                    scope: _scope.text.trim(),
                    days: _days,
                    offline: offline,
                  );
              Navigator.of(context).pop(grant);
            },
            icon: const Icon(Icons.qr_code_2_rounded, size: 20),
            label: const Text('Generate access code'),
          ),
        ],
      ),
    );
  }
}
