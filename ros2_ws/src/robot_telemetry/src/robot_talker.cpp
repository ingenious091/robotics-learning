#include <chrono>
#include <string>
#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

using namespace std::chrono_literals;

class RobotTalker : public rclcpp::Node {
public:
  RobotTalker() : Node("robot_talker"), count_(0) {
    publisher_ = this->create_publisher<std_msgs::msg::String>(
      "robot_status", 10);
    timer_ = this->create_wall_timer(
      1000ms,
      std::bind(&RobotTalker::publish_status, this));
    RCLCPP_INFO(this->get_logger(), "Robot talker started");
  }

private:
  void publish_status() {
    auto message = std_msgs::msg::String();
    message.data = "Robot status #" + std::to_string(count_++);
    RCLCPP_INFO(this->get_logger(), "Publishing: '%s'",
      message.data.c_str());
    publisher_->publish(message);
  }

  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr publisher_;
  rclcpp::TimerBase::SharedPtr timer_;
  size_t count_;
};

int main(int argc, char * argv[]) {
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<RobotTalker>());
  rclcpp::shutdown();
  return 0;
}