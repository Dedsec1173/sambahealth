import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';

import '../../core/state/session.dart';
import '../../core/theme/app_colors.dart';
import '../../core/widgets/motion.dart';
import '../../core/widgets/widgets.dart';
import '../../data/models/models.dart';

String _xaf(num amount) {
  final formatted = NumberFormat('#,##0', 'en_US').format(amount.round());
  return '$formatted XAF';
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
        _error = '$error'.replaceFirst('Exception: ', '');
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
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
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
                        child: Row(
                          children: [
                            Pressable(
                              onTap: () => context.go('/menu'),
                              child: Container(
                                width: 42,
                                height: 42,
                                decoration: BoxDecoration(
                                  color: AppColors.cream,
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(color: AppColors.line),
                                ),
                                child: const Icon(Icons.arrow_back_rounded, size: 20),
                              ),
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Billing',
                                    style: GoogleFonts.fraunces(
                                      fontSize: 26,
                                      fontWeight: FontWeight.w600,
                                      color: AppColors.ink,
                                    ),
                                  ),
                                  Text(
                                    'Statements, balances and secure payments',
                                    style: GoogleFonts.manrope(
                                      color: AppColors.muted,
                                      fontWeight: FontWeight.w700,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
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
                                  'Amount due',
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
                                      ? 'No open visit balances'
                                      : '${summary.openAccounts} open visit account${summary.openAccounts == 1 ? '' : 's'}',
                                  style: GoogleFonts.manrope(
                                    color: AppColors.muted,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                if (summary.overdueBalance > 0) ...[
                                  const SizedBox(height: 8),
                                  Text(
                                    'Overdue ${_xaf(summary.overdueBalance)}',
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
                                      : () => context.push('/billing/pay'),
                                  icon: const Icon(Icons.payments_rounded),
                                  label: const Text('Pay a bill'),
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
                                'Paperless billing',
                                style: GoogleFonts.manrope(
                                  fontWeight: FontWeight.w800,
                                  color: AppColors.ink,
                                ),
                              ),
                              subtitle: Text(
                                summary.preferences.paperless
                                    ? 'Statements are sent electronically'
                                    : 'Paper statements may also be mailed',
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
                          'Visit accounts',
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
                                          account.visitLabel,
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
                                    '${account.facility} · Service ${account.serviceDate}',
                                    style: GoogleFonts.manrope(
                                      color: AppColors.muted,
                                      fontWeight: FontWeight.w600,
                                      fontSize: 13,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Text(
                                    account.overdue
                                        ? 'Past due ${account.dueDate}'
                                        : 'Due ${account.dueDate}',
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
                                      onPressed: () => context.push(
                                        '/billing/pay',
                                        extra: account.id,
                                      ),
                                      child: const Text('Pay this account'),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ),
                        const SizedBox(height: 12),
                        Text(
                          'Payment history',
                          style: GoogleFonts.fraunces(
                            fontSize: 22,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 10),
                        if (summary.payments.isEmpty)
                          SambaCard(
                            child: Text(
                              'No payments yet. When you pay a visit account, the confirmation appears here.',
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
                                      payment.visitLabel,
                                      style: GoogleFonts.manrope(
                                        color: AppColors.muted,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      '${DateFormat('d MMM yyyy · HH:mm').format(payment.paidAt)} · ${payment.method} ·••${payment.last4}',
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
        _error = '$error'.replaceFirst('Exception: ', '');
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
    final account = _selected;
    if (account == null) {
      setState(() => _error = 'Choose a visit account.');
      return;
    }
    final amount = double.tryParse(_amount.text.trim()) ?? 0;
    if (amount <= 0) {
      setState(() => _error = 'Enter a payment amount.');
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
        _success =
            'Payment ${result.payment.confirmation} recorded for ${_xaf(result.payment.amount)}.';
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
        _error = '$error'.replaceFirst('Exception: ', '');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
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
                      child: Row(
                        children: [
                          Pressable(
                            onTap: () => context.go('/billing'),
                            child: Container(
                              width: 42,
                              height: 42,
                              decoration: BoxDecoration(
                                color: AppColors.cream,
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(color: AppColors.line),
                              ),
                              child: const Icon(Icons.arrow_back_rounded, size: 20),
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Text(
                              'Pay a bill',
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
                    const SizedBox(height: 18),
                    SambaCard(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Choose visit account',
                            style: GoogleFonts.fraunces(
                              fontSize: 22,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            'Pay in full or enter a partial amount. Demo payments settle instantly.',
                            style: GoogleFonts.manrope(
                              color: AppColors.muted,
                              height: 1.45,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          const SizedBox(height: 16),
                          if (openAccounts.isEmpty)
                            Text(
                              'All visit accounts are paid.',
                              style: GoogleFonts.manrope(
                                color: AppColors.forest,
                                fontWeight: FontWeight.w800,
                              ),
                            )
                          else ...[
                            DropdownButtonFormField<String>(
                              initialValue: _accountId,
                              decoration: const InputDecoration(
                                labelText: 'Visit account',
                              ),
                              items: [
                                for (final account in openAccounts)
                                  DropdownMenuItem(
                                    value: account.id,
                                    child: Text(
                                      '${account.visitLabel} · ${_xaf(account.balance)}',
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
                              decoration: const InputDecoration(
                                labelText: 'Amount (XAF)',
                                prefixIcon: Icon(Icons.payments_rounded),
                              ),
                            ),
                            const SizedBox(height: 12),
                            DropdownButtonFormField<String>(
                              initialValue: _method,
                              decoration: const InputDecoration(
                                labelText: 'Payment method',
                              ),
                              items: const [
                                DropdownMenuItem(
                                  value: 'card',
                                  child: Text('Card'),
                                ),
                                DropdownMenuItem(
                                  value: 'mobile_money',
                                  child: Text('Mobile money'),
                                ),
                                DropdownMenuItem(
                                  value: 'cash',
                                  child: Text('Cash at desk'),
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
                              decoration: const InputDecoration(
                                labelText: 'Last 4 digits',
                                counterText: '',
                                prefixIcon: Icon(Icons.credit_card_rounded),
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
                              label: Text(_busy ? 'Processing…' : 'Pay securely'),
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
