#!/usr/bin/env python3
"""Phase 5 patrol node: SKELETON. You build the behaviour; see docs/canvases/phase5-*.canvas.tsx.

What already works (setup, so the first thing you debug is your code and not the toolchain):
  - the package builds and `ros2 run warehouse_patrol patrol_node` finds this file
  - waypoints are loaded and validated from a YAML file (parameter `waypoints_file`)
  - the node runs on wall time like the rest of the Phase 4 stack (use_sim_time stays false)

What is missing, step by step:
  5.1  NavigateToPose action client + patrol loop (goal, feedback, result)
  5.2  failure policy: ABORTED -> retry once -> skip to the next waypoint
  5.3  GoToLocation service (warehouse_interfaces) that cancels the current goal and redirects
  5.4  launch file that starts the sim + Nav2 + this node with one command
"""

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node

from warehouse_patrol.waypoints import DEFAULT_WAYPOINTS_FILE, load_waypoints, yaw_to_quaternion
from rclpy.action import ActionClient
from nav2_msgs.action import NavigateToPose

from action_msgs.msg import GoalStatus
from std_msgs.msg import String
import json
from time import monotonic

from warehouse_interfaces.srv import GoToLocation

class PatrolNode(Node):
    def __init__(self):
        super().__init__('patrol_node')
        self.declare_parameter('waypoints_file', DEFAULT_WAYPOINTS_FILE)
        path = self.get_parameter('waypoints_file').get_parameter_value().string_value
        self.frame_id, self.order, self.waypoints = load_waypoints(path)
        self.get_logger().info(
            f'loaded {len(self.waypoints)} waypoints from {path}; patrol order: {" -> ".join(self.order)}')
        
        # connecting to the action server
        self._client = ActionClient(self, NavigateToPose, 'navigate_to_pose')

        self._index = 0
        self._completed_loops = 0

        self._state = 'WAITING_FOR_NAV2'

        self._status_pub = self.create_publisher(
            String,
            'patrol/status',
            10
            )

        self.declare_parameter('goal_timeout_sec', 45.0)
        self._goal_timeout_sec = self.get_parameter('goal_timeout_sec').get_parameter_value().double_value

        if self._goal_timeout_sec <= 0.0:
            raise ValueError('goal_timeout_sec must be greater than 0.0')

        self._goal_handle = None
        self._deadline_at = None
        self._timed_out = False
        self._last_outcome = None

        self._attempt = 1
        self._max_attempts = 2

        self._consecutive_skips = 0
        self._visited = []
        self._skipped = []

        self._has_accepted_goal = False

        self._pending_redirect = None

        self._deadline_timer = self.create_timer(
            0.2,
            self.check_deadline
        )

        self.declare_parameter('max_attempts', 2)
        self.declare_parameter('dispatch_interval_sec', 2.0)
        self.declare_parameter('max_consecutive_skips', 3)
        self.declare_parameter('max_loops', 2)

        max_attempts_param = self.get_parameter('max_attempts').get_parameter_value()
        self._max_attempts = int(max_attempts_param.integer_value)
        self._dispatch_interval_sec = (
            self.get_parameter('dispatch_interval_sec').get_parameter_value().double_value
        )
        self._max_consecutive_skips = int(
            self.get_parameter('max_consecutive_skips').get_parameter_value().integer_value
        )
        self._max_loops = int(self.get_parameter('max_loops').get_parameter_value().integer_value)

        if self._max_attempts < 1:
            raise ValueError('max_attempts must be at least 1')

        if self._dispatch_interval_sec <= 0.0:
            raise ValueError('dispatch_interval_sec must be positive')

        if self._max_consecutive_skips < 1:
            raise ValueError('max_consecutive_skips must be at least 1')

        if self._max_loops < 0:
            raise ValueError('max_loops must be 0 or greater')


        self._status_timer = self.create_timer(1.0, self.publish_status)
    
        self._timer = self.create_timer(self._dispatch_interval_sec, self.check_nav2)

        self._go_to_service = self.create_service(
            GoToLocation,
            'patrol/go_to_location',
            self.on_go_to_location
        )

    def schedule_pending_redirect(self):
        destination = self._pending_redirect
        if destination is None:
            return

        # Call only when no goal or acceptance response is outstanding.
        self._timer.cancel()

        self._pending_redirect = None
        self._index = self.order.index(destination)
        self._attempt = 1
        self._deadline_at = None
        self._timed_out = False

        self.get_logger().info(
            f'Scheduling redirect to: {destination}'
        )

        self.set_state('DWELL')
        self._timer.reset()
        self.publish_status()

    def on_go_to_location(self, request, response):
        name = request.location.strip()

        if name not in self.waypoints:
            valid_names = ', '.join(sorted(self.waypoints))
            response.success = False
            response.message = (
                f'Unknown location: {name!r}. '
                f'Valid locations: {valid_names}'
            )
            return response

        if name not in self.order:
            response.success = False
            response.message = (
                f'Location {name!r} is outside the patrol order.'
            )
            return response

        allowed_states = (
            'NAVIGATING',
            'CANCELLING',
            'DWELL',
            'RETRY_WAIT',
            'WAITING_FOR_NAV2',
        )

        if self._state not in allowed_states:
            response.success = False
            response.message = (
                f'Redirect unavailable in state: {self._state}'
            )
            return response

        if self._state == 'NAVIGATING':
            if self._goal_handle is None:
                response.success = False
                response.message = 'Active goal handle is missing.'
                return response

            try:
                self._cancel_future = (
                    self._goal_handle.cancel_goal_async()
                )
            except Exception as exc:
                response.success = False
                response.message = (
                    f'Could not request cancellation: {exc}'
                )
                return response

            self._pending_redirect = name
            self._deadline_at = None
            self._timed_out = False
            self.set_state('CANCELLING')

        elif self._state == 'CANCELLING':
            # A cancellation is already outstanding.
            # Only replace the destination to use afterward.
            self._pending_redirect = name
            self.publish_status()

        else:
            # Waiting/dwell/retry: no active goal to cancel.
            self._pending_redirect = name
            self.schedule_pending_redirect()

        self.get_logger().info(
            f'Latest redirect destination: {name}'
        )

        response.success = True
        response.message = (
            f'Redirect to {name!r} accepted; '
            'supersedes any earlier pending redirect.'
        )
        return response


    def advance_waypoint(self):
        self._index = (self._index + 1) % len(self.order)
        self._attempt = 1
        
        if self._index == 0:
            self._completed_loops += 1
            self.get_logger().info(
                f'Completed {self._completed_loops} loops'
            )

            if (
                self._max_loops > 0
                and self._completed_loops >= self._max_loops
            ):
                self.get_logger().info(
                    f'Reached loop limit: {self._max_loops}. '
                    'Patrol completed.'
                )
                self.set_state('COMPLETED')
                return

        self.set_state('DWELL')
        self._timer.reset()


    def handle_failure(self, outcome):
        name = self.order[self._index]
        self._last_outcome = outcome

        # Unexpected cancellation or an unknown outcome stops the patrol.
        if outcome not in ('ABORTED', 'TIMEOUT', 'REJECTED'):
            self.get_logger().error(
                f'Patrol stopped at {name}: {outcome}'
            )
            self.set_state('FAILED')
            return

        if self._attempt < self._max_attempts:
            self._attempt += 1

            self.get_logger().warning(
                f'{name}: {outcome}. '
                f'Retrying as attempt '
                f'{self._attempt}/{self._max_attempts}.'
            )

            self.set_state('RETRY_WAIT')
            self._timer.reset()
            return

        self._skipped.append(name)
        self._consecutive_skips += 1

        self.get_logger().warning(
            f'Skipping {name} after '
            f'{self._max_attempts} attempts. '
            f'Last outcome: {outcome}'
        )
        self.set_state('SKIPPED')

        if self._consecutive_skips >= self._max_consecutive_skips:
            self.get_logger().error(
                'Three consecutive waypoints skipped. Patrol stopped.'
            )
            self._timer.cancel()
            self.set_state('FAILED')
            return

        self.advance_waypoint()





    def check_nav2(self):
        
        if self._state not in (
            'WAITING_FOR_NAV2',
            'DWELL',
            'RETRY_WAIT',
        ):
            return

        if not self._client.server_is_ready():
            self.set_state('WAITING_FOR_NAV2')
            self.get_logger().info(
                'waiting for the navigate_to_pose action server...',
                throttle_duration_sec=5.0,
            )
            return
        self._timer.cancel()

        name = self.order[self._index]
        self.get_logger().info(
            f'Action server discovered, Next target will be: {name}'
        )
        self.send_current_goal()
    
    def send_current_goal(self):

        self._goal_handle = None
        self._deadline_at = None
        self._timed_out = False

        self.set_state('SENDING_GOAL')

        name = self.order[self._index]
        waypoint = self.waypoints[name]

        goal = NavigateToPose.Goal()

        goal.pose.header.frame_id = self.frame_id
        goal.pose.header.stamp = self.get_clock().now().to_msg()

        goal.pose.pose.position.x = waypoint.x
        goal.pose.pose.position.y = waypoint.y

        _, _, z, w = yaw_to_quaternion(waypoint.yaw)
        goal.pose.pose.orientation.z = z
        goal.pose.pose.orientation.w = w

        self.get_logger().info(
            f'Sending goal: {name}, '
            f'attempt {self._attempt}/{self._max_attempts}'
        )

        future = self._client.send_goal_async(
            goal,
            feedback_callback=self.on_feedback,
        )
        future.add_done_callback(self.on_goal_response)

    def on_goal_response(self, future):
        try:
            self._goal_handle = future.result()
        except Exception as e:
            self.get_logger().error(f'Goal response failed: {e}')
            self.set_state('FAILED')
            return

        if not self._goal_handle.accepted:
            self._goal_handle = None

            if not self._has_accepted_goal:
                self.get_logger().warning(
                    'Goal rejected during startup. Waiting before retrying.'
                )
                self.set_state('WAITING_FOR_NAV2')
                self._timer.reset()
            else:
                self.handle_failure('REJECTED')

            return
        
        self._has_accepted_goal = True

        self.get_logger().info(f'Goal accepted. Navigating to: {self.order[self._index]}')

        self._deadline_at = monotonic() + self._goal_timeout_sec

        self.set_state('NAVIGATING')

        result_future = self._goal_handle.get_result_async()
        result_future.add_done_callback(self.on_result)


    def on_feedback(self, feedback_message):
        feedback = feedback_message.feedback

        self.get_logger().info(
            f'Distance remaining: {feedback.distance_remaining:.2f} meters',
            throttle_duration_sec=2.0
        )
    
    def on_result(self, future):

        self._deadline_at = None


        try:
            response = future.result()
        except Exception as e:
            self.get_logger().error(f'Result failed: {e}')
            self.set_state('FAILED')
            return
        
        status_names = {
            GoalStatus.STATUS_SUCCEEDED: 'SUCCEEDED',
            GoalStatus.STATUS_CANCELED: 'CANCELED',
            GoalStatus.STATUS_ABORTED: 'ABORTED'
        }

        status = status_names.get(
            response.status,
            f'UNKNOWN ({response.status})'
        )

        nav_status = status

        if self._timed_out and response.status != GoalStatus.STATUS_SUCCEEDED:
            status = 'TIMEOUT'
        
        self._last_outcome = status
        self._goal_handle = None
        self._timed_out = False

        name = self.order[self._index]

        self.get_logger().info(
            f'{name} finished: {status} '
            f'(Nav2 status: {nav_status})'
           )

        if self._pending_redirect is not None:
            # Preserve success if the old goal beat cancellation.
            if response.status == GoalStatus.STATUS_SUCCEEDED:
                self._visited.append(name)
                self._consecutive_skips = 0
            else:
                self._last_outcome = 'REDIRECTED'

            self.schedule_pending_redirect()
            return                                      

        if response.status != GoalStatus.STATUS_SUCCEEDED:
            self.handle_failure(status)
            return

        self._visited.append(name)
        self._consecutive_skips = 0

        self.advance_waypoint()


    
    def publish_status(self):
        target = None if self._state == 'COMPLETED' else self.order[self._index]

        status = {
            'state': self._state,
            'target': target,
            'completed_loops': self._completed_loops,
            'last_outcome': self._last_outcome,
            'attempt': self._attempt,
            'visited': self._visited,
            'skipped': self._skipped,
            'consecutive_skips': self._consecutive_skips,
            'pending_redirect': self._pending_redirect,
        }

        message = String()
        message.data = json.dumps(status)

        self._status_pub.publish(message)



    def set_state(self, state):
        if state != self._state:
            self._state = state
            self.get_logger().info(f'State -> {state}')
            self.publish_status()
    
    def check_deadline(self):
        if self._state != 'NAVIGATING':
            return

        if self._goal_handle is None or self._deadline_at is None:
            return

        if monotonic() < self._deadline_at:
            return

        name = self.order[self._index]

        self._timed_out = True
        self._deadline_at = None
        self.set_state('CANCELLING')

        self.get_logger().warning(
            f'{name} exceeded {self._goal_timeout_sec:.1f}s. '
            'Requesting cancellation.'
        )

        try:
            self._cancel_future = self._goal_handle.cancel_goal_async()
        except Exception as exc:
            self.get_logger().error(
                f'Could not request cancellation: {exc}. '
                'Waiting for the final goal result.'
            )





def main(args=None):
    rclpy.init(args=args)
    node = PatrolNode()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):  # Ctrl-C / SIGTERM from a launch file
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()