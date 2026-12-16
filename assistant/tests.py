import json
from django.test import Client, TestCase
from django.urls import reverse

from .models import ChatHistory


class JarvisAssistantTests(TestCase):
    def setUp(self):
        self.client = Client()

    def test_home_dashboard_renders(self):
        response = self.client.get(reverse('home'))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'J.A.R.V.I.S.')
        self.assertIn('csrftoken', response.cookies)

    def test_csrf_enforced_on_process_endpoint(self):
        csrf_client = Client(enforce_csrf_checks=True)
        response = csrf_client.post(
            reverse('process_message'),
            data=json.dumps({'message': 'hello'}),
            content_type='application/json',
        )
        self.assertEqual(response.status_code, 403)

    def test_process_smart_commands_and_persistence(self):
        cases = [
            ('Hello JARVIS', 'JARVIS', None),
            ('What time is it?', 'current time is', None),
            ("What is today's date?", "Today's date is", None),
            ('Open Google', 'Opening Google', 'https://www.google.com'),
            ('Open YouTube', 'Opening YouTube', 'https://www.youtube.com'),
            ('Open Facebook', 'Opening Facebook', 'https://www.facebook.com'),
            ('Search Google for Django tutorial', 'Searching Google', 'https://www.google.com/search?q=Django+tutorial'),
            ('Tell me a joke', '', None),
            ('Help', 'Here is what I can do', None),
            ('Calculate 15 * 4', '60', None),
        ]

        for message, expected_text, expected_url in cases:
            response = self.client.post(
                reverse('process_message'),
                data=json.dumps({'message': message, 'timezone': 'Asia/Karachi'}),
                content_type='application/json',
            )
            self.assertEqual(response.status_code, 200)
            payload = response.json()
            self.assertTrue(payload['ok'])
            if expected_text:
                self.assertIn(expected_text, payload['entry']['assistant_response'])
            if expected_url:
                self.assertEqual(payload['action']['url'], expected_url)

        self.assertEqual(ChatHistory.objects.count(), len(cases))

    def test_validation_rejects_empty_and_invalid_json(self):
        empty_res = self.client.post(
            reverse('process_message'),
            data=json.dumps({'message': '   '}),
            content_type='application/json',
        )
        self.assertEqual(empty_res.status_code, 400)
        self.assertFalse(empty_res.json()['ok'])

        bad_json = self.client.post(
            reverse('process_message'),
            data='not-json',
            content_type='application/json',
        )
        self.assertEqual(bad_json.status_code, 400)

    def test_history_and_clear_endpoints(self):
        ChatHistory.objects.create(user_message='Hi', assistant_response='Hello!')
        history_res = self.client.get(reverse('get_history'))
        self.assertEqual(history_res.status_code, 200)
        self.assertEqual(len(history_res.json()['history']), 1)

        clear_res = self.client.post(reverse('clear_history'))
        self.assertEqual(clear_res.status_code, 200)
        self.assertEqual(clear_res.json()['deleted_count'], 1)
        self.assertEqual(ChatHistory.objects.count(), 0)

    def test_health_endpoint(self):
        res = self.client.get(reverse('health_check'))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['status'], 'online')
