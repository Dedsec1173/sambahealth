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
import '../../data/models/models.dart';

String _xaf(num amount) => formatFcfa(amount.round());

String _isoDate(String iso, bool fr) {
  final date = DateTime.tryParse(iso.trim());
  if (date == null) return iso;
  return DateFormat('d MMMM yyyy', fr ? 'fr' : 'en').format(date);
}

class BillingHubScreen extends ConsumerStatefulWidget {
  const BillingHubScreen({super.key});

  @override
  ConsumerState<BillingHubScreen> createState() => _BillingHubScreenState();
}

class _BillingHubScreenState extends ConsumerState<BillingHubScreen> {
  BillingSummary? _summary;
  var _loading = true;
  var _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final summary =
          await ref.read(walletProvider.notifier).fetchBillingSummary();
      if (!mounted) return;
      setState(() {
        _summary = summary;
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

  Future<void> _togglePaperless(bool value) async {
    setState(() => _busy = true);
    try {
      final summary = await ref
          .read(walletProvider.notifier)
          .updateBillingPreferences(paperless: value);
      if (!mounted) return;
      setState(() {
        _summary = summary;
        _busy = false;
      });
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
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final summary = _summary;
    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
                    children: [
                      FadeSlideIn(
                        child: ScreenHeader(
                          title: l10n.hubBilling,
                          subtitle: l10n.hubBillingSubtitle,
                          onBack: () => context.canPop()
                              ? context.pop()
                              : context.go('/menu'),
                        ),
                      ),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Text(
                          _error!,
                          style: GoogleFonts.manrope(
                            color: AppColors.danger,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                      const SizedBox(height: 18),
                      if (summary != null) ...[
                        FadeSlideIn(
                          order: 1,
                          child: SambaCard(
                            padding: const EdgeInsets.all(20),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  fr ? 'Montant à payer' : 'Amount due',
                                  style: GoogleFonts.manrope(
                                    color: AppColors.muted,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 12,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  _xaf(summary.totalBalance),
                                  style: GoogleFonts.fraunces(
                                    fontSize: 34,
                                    fontWeight: FontWeight.w600,
                                    color: AppColors.ink,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  summary.openAccounts == 0
                                      ? (fr
                                            ? 'Aucun solde de visite ouvert'
                                            : 'No open visit balances')
                                      : (fr
                                            ? '${summary.openAccounts} compte${summary.openAccounts == 1 ? '' : 's'} de visite ouvert${summary.openAccounts == 1 ? '' : 's'}'
                                            : '${summary.openAccounts} open visit account${summary.openAccounts == 1 ? '' : 's'}'),
                                  style: GoogleFonts.manrope(
                                    color: AppColors.muted,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                if (summary.overdueBalance > 0) ...[
                                  const SizedBox(height: 8),
                                  Text(
                                    fr
                                        ? 'En retard ${_xaf(summary.overdueBalance)}'
                                        : 'Overdue ${_xaf(summary.overdueBalance)}',
                                    style: GoogleFonts.manrope(
                                      color: AppColors.danger,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ],
                                const SizedBox(height: 16),
                                FilledButton.icon(
                                  onPressed: summary.totalBalance <= 0
                                      ? null
                                      : () async {
                                          // Report D5: the server state was
                                          // already correct, only this screen
                                          // kept the old balance. Re-read it
                                          // when the pay sheet closes.
                                          await context.push('/billing/pay');
                                          if (mounted) await _load();
                                        },
                                  icon: const Icon(Icons.payments_rounded),
                                  label: Text(l10n.payABill),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 14),
                        FadeSlideIn(
                          order: 2,
                          child: SambaCard(
                            child: SwitchListTile.adaptive(
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                fr ? 'Facturation sans papier' : 'Paperless billing',
                                style: GoogleFonts.manrope(
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.ink,
                                ),
                              ),
                              subtitle: Text(
                                summary.preferences.paperless
                                    ? (fr
                                          ? 'Les relevés sont envoyés électroniquement'
                                          : 'Statements are sent electronically')
                                    : (fr
                                          ? 'Les relevés papier peuvent aussi être envoyés par courrier'
                                          : 'Paper statements may also be mailed'),
                                style: GoogleFonts.manrope(
                                  color: AppColors.muted,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              value: summary.preferences.paperless,
                              onChanged: _busy ? null : _togglePaperless,
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),
                        Text(
                          fr ? 'Comptes de visite' : 'Visit accounts',
                          style: GoogleFonts.fraunces(
                            fontSize: 22,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 10),
                        for (final account in summary.accounts)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 10),
                            child: SambaCard(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Row(
                                    children: [
                                      Expanded(
                                        child: Text(
                                          l10n.billingServiceLabel(
                                            account.visitLabel,
                                          ),
                                          style: GoogleFonts.manrope(
                                            fontWeight: FontWeight.w800,
                                            color: AppColors.ink,
                                          ),
                                        ),
                                      ),
                                      Text(
                                        _xaf(account.balance),
                                        style: GoogleFonts.manrope(
                                          fontWeight: FontWeight.w800,
                                          color: account.balance > 0
                                              ? AppColors.forest
                                              : AppColors.muted,
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 6),
                                  Text(
                                    fr
                                        ? '${account.facility} · Prestation du ${_isoDate(account.serviceDate, fr)}'
                                        : '${account.facility} · Service ${_isoDate(account.serviceDate, fr)}',
                                    style: GoogleFonts.manrope(
                                      color: AppColors.muted,
                                      fontWeight: FontWeight.w600,
                                      fontSize: 13,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    account.overdue
                                        ? (fr
                                              ? 'Échu le ${_isoDate(account.dueDate, fr)}'
                                              : 'Past due ${_isoDate(account.dueDate, fr)}')
                                        : (fr
                                              ? 'Échéance ${_isoDate(account.dueDate, fr)}'
                                              : 'Due ${_isoDate(account.dueDate, fr)}'),
                                    style: GoogleFonts.manrope(
                                      color: account.overdue
                                          ? AppColors.danger
                                          : AppColors.muted,
                                      fontWeight: FontWeight.w700,
                                      fontSize: 12.5,
                                    ),
                                  ),
                                  if (account.balance > 0) ...[
                                    const SizedBox(height: 12),
                                    OutlinedButton(
                                      onPressed: () async {
                                        await context.push(
                                          '/billing/pay',
                                          extra: account.id,
                                        );
                                        if (mounted) await _load();
                                      },
                                      child: Text(l10n.payThisAccount),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        const SizedBox(height: 12),
                        Text(
                          fr ? 'Historique des paiements' : 'Payment history',
                          style: GoogleFonts.fraunces(
                            fontSize: 22,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 10),
                        if (summary.payments.isEmpty)
                          SambaCard(
                            child: Text(
                              fr
                                  ? 'Aucun paiement pour l\'instant. Quand vous payez un compte de visite, la confirmation apparaît ici.'
                                  : 'No payments yet. When you pay a visit account, the confirmation appears here.',
                              style: GoogleFonts.manrope(
                                color: AppColors.muted,
                                height: 1.45,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          )
                        else
                          for (final payment in summary.payments)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 10),
                              child: SambaCard(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      _xaf(payment.amount),
                                      style: GoogleFonts.manrope(
                                        fontWeight: FontWeight.w800,
                                        color: AppColors.ink,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      l10n.billingServiceLabel(
                                        payment.visitLabel,
                                      ),
                                      style: GoogleFonts.manrope(
                                        color: AppColors.muted,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      '${DateFormat('d MMM yyyy · HH:mm', fr ? 'fr' : 'en').format(doualaDisplay(payment.paidAt))} · ${l10n.billingMethodLabel(payment.method)} ·••${payment.last4}',
                                      style: GoogleFonts.manrope(
                                        color: AppColors.muted,
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    Text(
                                      payment.confirmation,
                                      style: GoogleFonts.manrope(
                                        color: AppColors.forest,
                                        fontSize: 12,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                      ],
                    ],
                  ),
                ),
        ),
      ),
    );
  }
}

class PayBillScreen extends ConsumerStatefulWidget {
  const PayBillScreen({super.key, this.accountId});

  final String? accountId;

  @override
  ConsumerState<PayBillScreen> createState() => _PayBillScreenState();
}

class _PayBillScreenState extends ConsumerState<PayBillScreen> {
  BillingSummary? _summary;
  String? _accountId;
  final _amount = TextEditingController();
  final _last4 = TextEditingController(text: '4242');
  String _method = 'card';
  var _loading = true;
  var _busy = false;
  String? _error;
  String? _success;

  @override
  void initState() {
    super.initState();
    _accountId = widget.accountId;
    _load();
  }

  @override
  void dispose() {
    _amount.dispose();
    _last4.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final summary =
          await ref.read(walletProvider.notifier).fetchBillingSummary();
      if (!mounted) return;
      final open = summary.accounts.where((item) => item.balance > 0).toList();
      BillingAccount? selected;
      for (final account in open) {
        if (account.id == _accountId) {
          selected = account;
          break;
        }
      }
      selected ??= open.isEmpty ? null : open.first;
      setState(() {
        _summary = summary;
        _accountId = selected?.id;
        if (selected != null) {
          _amount.text = selected.balance.round().toString();
        }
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

  BillingAccount? get _selected {
    final summary = _summary;
    if (summary == null || _accountId == null) return null;
    for (final account in summary.accounts) {
      if (account.id == _accountId) return account;
    }
    return null;
  }

  Future<void> _pay() async {
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final account = _selected;
    if (account == null) {
      setState(
        () => _error = fr
            ? 'Choisissez un compte de visite.'
            : 'Choose a visit account.',
      );
      return;
    }
    final amount = double.tryParse(_amount.text.trim()) ?? 0;
    if (amount <= 0) {
      setState(
        () => _error = fr
            ? 'Saisissez un montant à payer.'
            : 'Enter a payment amount.',
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _success = null;
    });
    try {
      final result = await ref.read(walletProvider.notifier).payBill(
            accountId: account.id,
            amount: amount,
            method: _method,
            last4: _last4.text.trim(),
          );
      if (!mounted) return;
      setState(() {
        _summary = result.summary;
        _busy = false;
        _success = fr
            ? 'Paiement ${result.payment.confirmation} enregistré pour ${_xaf(result.payment.amount)}.'
            : 'Payment ${result.payment.confirmation} recorded for ${_xaf(result.payment.amount)}.';
        final remaining =
            result.summary.accounts.where((item) => item.balance > 0).toList();
        _accountId = remaining.isEmpty ? null : remaining.first.id;
        final next = _selected;
        _amount.text = next == null ? '' : next.balance.round().toString();
      });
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
    final fr = Localizations.localeOf(context).languageCode == 'fr';
    final openAccounts =
        _summary?.accounts.where((item) => item.balance > 0).toList() ?? const [];

    return Scaffold(
      body: SambaBackground(
        child: SafeArea(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
                  children: [
                    FadeSlideIn(
                      child: ScreenHeader(
                        title: l10n.payABill,
                        subtitle: l10n.hubBillingSubtitle,
                        onBack: () => context.go('/billing'),
                      ),
                    ),
                    const SizedBox(height: 18),
                    SambaCard(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            fr ? 'Choisir un compte de visite' : 'Choose visit account',
                            style: GoogleFonts.fraunces(
                              fontSize: 22,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            fr
                                ? 'Payez le solde complet ou saisissez un montant partiel. Les paiements sont simulés dans ce pilote : le registre est mis à jour, mais aucune carte n\'est débitée et aucun argent ne circule.'
                                : 'Pay in full or enter a partial amount. Payments are simulated in this pilot: the ledger updates, but no card is charged and no money moves.',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              height: 1.45,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 16),
                          if (openAccounts.isEmpty)
                            Text(
                              fr
                                  ? 'Tous les comptes de visite sont payés.'
                                  : 'All visit accounts are paid.',
                              style: GoogleFonts.manrope(
                                color: AppColors.forest,
                                fontWeight: FontWeight.w800,
                              ),
                            )
                          else ...[
                            DropdownButtonFormField<String>(
                              initialValue: _accountId,
                              decoration: InputDecoration(
                                labelText: fr
                                    ? 'Compte de visite'
                                    : 'Visit account',
                              ),
                              items: [
                                for (final account in openAccounts)
                                  DropdownMenuItem(
                                    value: account.id,
                                    child: Text(
                                      '${l10n.billingServiceLabel(account.visitLabel)} · ${_xaf(account.balance)}',
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                              ],
                              onChanged: (value) {
                                setState(() {
                                  _accountId = value;
                                  final account = _selected;
                                  if (account != null) {
                                    _amount.text =
                                        account.balance.round().toString();
                                  }
                                });
                              },
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _amount,
                              keyboardType: TextInputType.number,
                              decoration: InputDecoration(
                                labelText: fr
                                    ? 'Montant (XAF)'
                                    : 'Amount (XAF)',
                                prefixIcon: const Icon(Icons.payments_rounded),
                              ),
                            ),
                            const SizedBox(height: 12),
                            DropdownButtonFormField<String>(
                              initialValue: _method,
                              decoration: InputDecoration(
                                labelText: fr
                                    ? 'Mode de paiement'
                                    : 'Payment method',
                              ),
                              items: [
                                DropdownMenuItem(
                                  value: 'card',
                                  child: Text(l10n.payMethodCard),
                                ),
                                DropdownMenuItem(
                                  value: 'mobile_money',
                                  child: Text(l10n.payMethodMobileMoney),
                                ),
                                DropdownMenuItem(
                                  value: 'cash',
                                  child: Text(l10n.payMethodCash),
                                ),
                              ],
                              onChanged: (value) {
                                if (value != null) {
                                  setState(() => _method = value);
                                }
                              },
                            ),
                            const SizedBox(height: 12),
                            TextField(
                              controller: _last4,
                              maxLength: 4,
                              keyboardType: TextInputType.number,
                              decoration: InputDecoration(
                                labelText: fr
                                    ? '4 derniers chiffres'
                                    : 'Last 4 digits',
                                counterText: '',
                                prefixIcon: const Icon(Icons.credit_card_rounded),
                              ),
                            ),
                            if (_error != null) ...[
                              const SizedBox(height: 10),
                              Text(
                                _error!,
                                style: GoogleFonts.manrope(
                                  color: AppColors.danger,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                            if (_success != null) ...[
                              const SizedBox(height: 10),
                              Text(
                                _success!,
                                style: GoogleFonts.manrope(
                                  color: AppColors.forest,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: _busy ? null : _pay,
                              icon: _busy
                                  ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Icon(Icons.lock_rounded),
                              label: Text(
                                _busy
                                    ? (fr ? 'Traitement…' : 'Processing…')
                                    : (fr
                                          ? 'Payer en toute sécurité'
                                          : 'Pay securely'),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}
