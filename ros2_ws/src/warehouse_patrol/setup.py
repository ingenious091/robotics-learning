from glob import glob

from setuptools import setup

package_name = 'warehouse_patrol'

setup(
    name=package_name,
    version='0.1.0',
    packages=[package_name],
    data_files=[
        ('share/ament_index/resource_index/packages', ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
        # Anything dropped into launch/ or config/ is installed without editing this file again.
        ('share/' + package_name + '/launch', glob('launch/*.py')),
        ('share/' + package_name + '/config', glob('config/*.yaml')),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='prashant',
    maintainer_email='prashant.k2@example.com',
    description='Phase 5 patrol / go-to-location node on top of Nav2.',
    license='Apache-2.0',
    tests_require=['pytest'],
    entry_points={
        'console_scripts': [
            'patrol_node = warehouse_patrol.patrol_node:main',
        ],
    },
)
