import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/appointments/book_appointment_screen.dart';
import '../../features/auth/login_screen.dart';
import '../../features/auth/register_screen.dart';
import '../../features/companion/companion_screen.dart';
import '../../features/consent/consent_screen.dart';
import '../../features/messages/messages_screen.dart';
import '../../features/messages/new_message_screen.dart';
import '../../features/onboarding/onboarding_screen.dart';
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
      if (!session.onboarded && path != '/onboarding') return '/onboarding';
      if (session.onboarded &&
          !session.registered &&
          path != '/register' &&
          path != '/login') {
        return '/register';
      }
      if (session.onboarded &&
          session.registered &&
          !session.signedIn &&
          path != '/login' &&
          path != '/register') {
        return '/login';
      }
      if (session.signedIn &&
          (path == '/login' ||
              path == '/onboarding' ||
              path == '/register' ||
              path == '/splash')) {
        return '/wallet';
      }
      return null;
    },
    routes: [
      GoRoute(path: '/splash', builder: (context, state) => const SplashScreen()),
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
        builder: (context, state) => const CompanionScreen(),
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
                path: '/records',
                builder: (context, state) => const RecordsScreen(),
                routes: [
                  GoRoute(
                    parentNavigatorKey: _rootKey,
                    path: ':id',
                    builder: (context, state) {
                      final id = state.pathParameters['id']!;
                      return RecordDetailScreen(eventId: id);
                    },
                  ),
                ],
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
                path: '/consent',
                builder: (context, state) => const ConsentScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/profile',
                builder: (context, state) => const ProfileScreen(),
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
