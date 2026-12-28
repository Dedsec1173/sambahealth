import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/appointments/book_appointment_screen.dart';
import '../../features/auth/login_screen.dart';
import '../../features/auth/register_screen.dart';
import '../../features/billing/billing_hub_screen.dart';
import '../../features/care/care_menu_screen.dart';
import '../../features/care/care_team_screen.dart';
import '../../features/care/find_care_screen.dart';
import '../../features/care/medications_hub_screen.dart';
import '../../features/care/pharmacy_picker_screen.dart';
import '../../features/care/reminders_screen.dart';
import '../../features/care/results_hub_screen.dart';
import '../../features/care/visits_hub_screen.dart';
import '../../features/companion/companion_screen.dart';
import '../../features/consent/consent_screen.dart';
import '../../features/labs/lab_detail_screen.dart';
import '../../features/labs/labs_screen.dart';
import '../../features/messages/messages_screen.dart';
import '../../features/messages/new_message_screen.dart';
import '../../features/onboarding/onboarding_screen.dart';
import '../../features/profile/data_rights_screen.dart';
import '../../features/profile/privacy_policy_screen.dart';
import '../../features/profile/profile_screen.dart';
import '../../features/records/record_detail_screen.dart';
import '../../features/records/records_screen.dart';
import '../../features/shell/app_shell.dart';
import '../../features/splash/splash_screen.dart';
import '../../features/wallet/wallet_screen.dart';
import '../state/session.dart';

final _rootKey = GlobalKey<NavigatorState>();

final routerProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    navigatorKey: _rootKey,
    initialLocation: '/splash',
    refreshListenable: GoRouterRefresh(ref),
    redirect: (context, state) {
      final session = ref.read(sessionProvider);
      final path = state.matchedLocation;
      if (path == '/splash') return null;

      // Signed-in users stay in the app, even if older sessions missed flags.
      if (session.signedIn) {
        if (path == '/login' || path == '/onboarding' || path == '/register') {
          return '/wallet';
        }
        return null;
      }

      if (!session.onboarded && path != '/onboarding') return '/onboarding';
      if (session.onboarded &&
          !session.registered &&
          path != '/register' &&
          path != '/login') {
        return '/register';
      }
      if (session.onboarded &&
          session.registered &&
          path != '/login' &&
          path != '/register') {
        return '/login';
      }
      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => const OnboardingScreen(),
      ),
      GoRoute(path: '/login', builder: (context, state) => const LoginScreen()),
      GoRoute(
        path: '/register',
        builder: (context, state) => const RegisterScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/companion',
        builder: (context, state) =>
            CompanionScreen(initialPrompt: state.extra as String?),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/care-team',
        builder: (context, state) => const CareTeamScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/find-care',
        builder: (context, state) => const FindCareScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/labs',
        builder: (context, state) =>
            LabsScreen(orderId: state.uri.queryParameters['order']),
        routes: [
          GoRoute(
            parentNavigatorKey: _rootKey,
            path: 'lab/:labId',
            builder: (context, state) {
              final exams = state.uri.queryParameters['exams'] ?? '';
              return LabDetailScreen(
                labId: state.pathParameters['labId']!,
                examCodes: exams.isEmpty ? const [] : exams.split(','),
                orderId: state.uri.queryParameters['order'],
              );
            },
          ),
        ],
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/reminders',
        builder: (context, state) =>
            RemindersScreen(initialText: state.uri.queryParameters['text']),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/results',
        builder: (context, state) => const ResultsHubScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/billing',
        builder: (context, state) => const BillingHubScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/billing/pay',
        builder: (context, state) {
          final accountId = state.extra is String
              ? state.extra as String
              : null;
          return PayBillScreen(accountId: accountId);
        },
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/consent',
        builder: (context, state) => const ConsentScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/profile',
        builder: (context, state) => const ProfileScreen(),
        routes: [
          GoRoute(
            parentNavigatorKey: _rootKey,
            path: 'privacy',
            builder: (context, state) => const PrivacyPolicyScreen(),
          ),
          GoRoute(
            parentNavigatorKey: _rootKey,
            path: 'data-rights',
            builder: (context, state) => const DataRightsScreen(),
          ),
        ],
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/messages/new',
        builder: (context, state) => const NewMessageScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/messages/:threadId',
        builder: (context, state) {
          final id = Uri.decodeComponent(state.pathParameters['threadId']!);
          return MessageThreadScreen(threadId: id);
        },
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/pharmacy-picker',
        builder: (context, state) => PharmacyPickerRouteScreen(
          medication: state.uri.queryParameters['medication'] ?? '',
        ),
      ),
      GoRoute(
        parentNavigatorKey: _rootKey,
        path: '/records/:id',
        builder: (context, state) {
          final id = state.pathParameters['id']!;
          return RecordDetailScreen(eventId: id);
        },
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return AppShell(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/wallet',
                builder: (context, state) => const WalletScreen(),
                routes: [
                  GoRoute(
                    parentNavigatorKey: _rootKey,
                    path: 'book',
                    builder: (context, state) => const BookAppointmentScreen(),
                  ),
                ],
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/visits',
                builder: (context, state) => const VisitsHubScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/messages',
                builder: (context, state) => const MessagesScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/medications',
                builder: (context, state) => const MedicationsHubScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/menu',
                builder: (context, state) => const CareMenuScreen(),
                routes: [
                  GoRoute(
                    parentNavigatorKey: _rootKey,
                    path: 'records',
                    builder: (context, state) => const RecordsScreen(),
                  ),
                ],
              ),
            ],
          ),
        ],
      ),
    ],
  );
});

class GoRouterRefresh extends ChangeNotifier {
  GoRouterRefresh(this.ref) {
    ref.listen(sessionProvider, (previous, next) => notifyListeners());
  }

  final Ref ref;
}
