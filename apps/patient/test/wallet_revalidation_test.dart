import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:samba_health/data/api/samba_api.dart';

void main() {
  late HttpServer server;
  late SambaApi api;
  late Map<String, dynamic> body;
  late String etag;
  final sentValidators = <String?>[];

  setUp(() async {
    body = {
      'patient': {'fullName': 'Awa Nkeng'},
      'records': [],
      'consents': [],
      'logs': [],
    };
    etag = '"wallet-v1"';
    sentValidators.clear();

    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      if (request.uri.path != '/v1/wallet') {
        request.response.statusCode = HttpStatus.notFound;
        await request.response.close();
        return;
      }
      final validator = request.headers.value('if-none-match');
      sentValidators.add(validator);
      request.response.headers.set('etag', etag);
      if (validator == etag) {
        request.response.statusCode = HttpStatus.notModified;
        await request.response.close();
        return;
      }
      request.response.headers.contentType = ContentType.json;
      request.response.write(jsonEncode(body));
      await request.response.close();
    });
    api = SambaApi(baseUrl: 'http://127.0.0.1:${server.port}', token: 'tok-1');
  });

  tearDown(() async {
    await server.close(force: true);
  });

  test('revalidates the wallet with the ETag from the last read', () async {
    final first = await api.fetchWallet();
    expect(first.patient?.fullName, 'Awa Nkeng');
    expect(sentValidators, [null]);

    // The server answers 304 with no body; the wallet must still come back.
    final second = await api.fetchWallet();
    expect(sentValidators, [null, '"wallet-v1"']);
    expect(second.patient?.fullName, 'Awa Nkeng');
  });

  test('a changed ETag brings the new snapshot instead of the cached one', () async {
    await api.fetchWallet();
    body = {
      ...body,
      'patient': {'fullName': 'Awa Nkeng M.'},
    };
    etag = '"wallet-v2"';

    final updated = await api.fetchWallet();
    expect(sentValidators.last, '"wallet-v1"');
    expect(updated.patient?.fullName, 'Awa Nkeng M.');

    await api.fetchWallet();
    expect(sentValidators.last, '"wallet-v2"');
  });

  test('switching account drops the validator so the next read is full', () async {
    await api.fetchWallet();
    api.updateToken('tok-2');

    final fresh = await api.fetchWallet();
    expect(sentValidators.last, isNull);
    expect(fresh.patient?.fullName, 'Awa Nkeng');
  });

  test('a 401 still surfaces as an error while revalidating', () async {
    await api.fetchWallet();
    await server.close(force: true);
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      request.response.statusCode = HttpStatus.unauthorized;
      request.response.headers.contentType = ContentType.json;
      request.response.write(jsonEncode({'error': 'Session expired.'}));
      await request.response.close();
    });
    api.updateBaseUrl('http://127.0.0.1:${server.port}');

    await expectLater(
      api.fetchWallet(),
      throwsA(
        predicate((error) => '$error'.contains('Session expired.')),
      ),
    );
  });
}
