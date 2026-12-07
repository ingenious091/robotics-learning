#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

class RobotListener : public rclcpp::Node {
public:
  RobotListener() : Node("robot_listener") {
    subscription_ = this->create_subscription<std_msgs::msg::String>(
      "robot_status", 10,
      std::bind(&RobotListener::on_status, this,
        std::placeholders::_1));
    RCLCPP_INFO(this->get_logger(), "Robot listener started");
  }

private:
  void on_status(const std_msgs::msg::String & msg) {
    RCLCPP_INFO(this->get_logger(),
      "Received: '%s'", msg.data.c_str());
  }

  rclcpp::Subscription<std_msgs::msg::String>::SharedPtr subscription_;
};

int main(int argc, char * argv[]) {
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<RobotListener>());
  rclcpp::shutdown();
  return 0;
}